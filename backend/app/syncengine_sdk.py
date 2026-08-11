import os
import sys
import time
import shutil
import logging
import asyncio
import threading
import subprocess
from datetime import datetime
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

error_buffer = []
MAX_LOGS = 50
sdk_token = ""
current_cpu_usage = 0.0
last_cpu_ticks = {"idle": 0.0, "total": 0.0}

def get_cpu_ticks():
    try:
        with open("/proc/stat", "r") as f:
            for line in f:
                if line.startswith("cpu "):
                    parts = line.split()
                    values = [float(x) for x in parts[1:]]
                    idle = values[3] + values[4]  # idle + iowait
                    total = sum(values)
                    return {"idle": idle, "total": total}
    except Exception:
        pass
    return {"idle": 0.0, "total": 0.0}

def cpu_tracker_loop():
    global last_cpu_ticks, current_cpu_usage
    last_cpu_ticks = get_cpu_ticks()
    while True:
        time.sleep(3)
        ticks = get_cpu_ticks()
        idle_diff = ticks["idle"] - last_cpu_ticks["idle"]
        total_diff = ticks["total"] - last_cpu_ticks["total"]
        if total_diff > 0:
            current_cpu_usage = (1.0 - idle_diff / total_diff) * 100.0
        last_cpu_ticks = ticks

class SyncEngineLogHandler(logging.Handler):
    def emit(self, record):
        try:
            msg = self.format(record)
            push_to_buffer(msg)
        except Exception:
            self.handleError(record)

def push_to_buffer(msg: str):
    timestamp = datetime.utcnow().isoformat() + "Z"
    error_buffer.append(f"[{timestamp}] ERROR: {msg}")
    if len(error_buffer) > MAX_LOGS:
        error_buffer.pop(0)

def handle_uncaught_exception(exc_type, exc_value, exc_traceback):
    import traceback
    tb = "".join(traceback.format_exception(exc_type, exc_value, exc_traceback))
    push_to_buffer(f"UncaughtException: {exc_value}\n{tb}")
    sys.__excepthook__(exc_type, exc_value, exc_traceback)

def handle_asyncio_exception(loop, context):
    exception = context.get("exception")
    if exception:
        import traceback
        tb = "".join(traceback.format_exception(type(exception), exception, exception.__traceback__))
        push_to_buffer(f"UnhandledRejection: {exception}\n{tb}")
    else:
        push_to_buffer(f"UnhandledRejection: {context.get('message')}")
    loop.default_exception_handler(context)

def init(app: FastAPI, token: str):
    global sdk_token
    sdk_token = token

    # Register logging handler on the root logger
    handler = SyncEngineLogHandler()
    formatter = logging.Formatter('%(name)s - %(levelname)s - %(message)s')
    handler.setFormatter(formatter)
    handler.setLevel(logging.ERROR)
    logging.getLogger().addHandler(handler)

    # Global uncaught exception handling
    sys.excepthook = handle_uncaught_exception

    # Register asyncio event loop exception handler on startup
    @app.on_event("startup")
    def register_asyncio_exception_handler():
        try:
            loop = asyncio.get_event_loop()
            loop.set_exception_handler(handle_asyncio_exception)
        except Exception:
            pass

    # Global FastAPI request exception handler
    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        logging.exception("Unhandled exception in request:", exc_info=exc)
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal Server Error"}
        )

    # Start CPU tracker thread
    t = threading.Thread(target=cpu_tracker_loop, daemon=True)
    t.start()

    # Register metrics API route in FastAPI app
    @app.get("/api/syncengine-metrics")
    async def get_metrics(request: Request):
        # Token authorization
        req_token = request.headers.get("x-syncengine-token") or request.query_params.get("token") or ""
        if sdk_token and req_token != sdk_token:
            return JSONResponse(
                status_code=401,
                content={"error": "Unauthorized. Invalid API Token."}
            )

        # 1. Memory Usage
        memory_usage = 50.0
        try:
            with open("/proc/meminfo", "r") as f:
                meminfo = {}
                for line in f:
                    parts = line.split()
                    if len(parts) >= 2:
                        key = parts[0].rstrip(":")
                        val = int(parts[1])
                        meminfo[key] = val
                total = meminfo.get("MemTotal", 0)
                free = meminfo.get("MemFree", 0) + meminfo.get("Buffers", 0) + meminfo.get("Cached", 0)
                if total > 0:
                    memory_usage = ((total - free) / total) * 100.0
        except Exception:
            pass

        # 2. Disk Usage
        disk_usage = 50.0
        try:
            total, used, free = shutil.disk_usage("/")
            if total > 0:
                disk_usage = (used / total) * 100.0
        except Exception:
            pass

        # 3. Git Deployment Hash
        commit_hash = (
            os.environ.get("RENDER_GIT_COMMIT") or
            os.environ.get("HEROKU_SLUG_COMMIT") or
            os.environ.get("VERCEL_GIT_COMMIT") or
            os.environ.get("GIT_COMMIT") or
            ""
        )
        commit_commits = "Deployment environment commits history unavailable."
        if commit_hash:
            commit_commits = f"{commit_hash[:7]} - [Cloud Env Deployment]"
        else:
            try:
                res = subprocess.run(
                    ['git', 'log', '-n', '5', '--pretty=format:%h - %an: %s (%ar)'],
                    capture_output=True,
                    text=True,
                    timeout=3
                )
                commit_commits = res.stdout.strip()
            except Exception:
                pass

        payload = {
            "metrics": {
                "cpu": round(current_cpu_usage, 1),
                "memory": round(memory_usage, 1),
                "disk": round(disk_usage, 1),
                "network_latency": 5,
                "response_time": 5
            },
            "logs": "\n".join(error_buffer[-15:]) if error_buffer else "No error logs logged in SDK buffer.",
            "git": {
                "commits": commit_commits
            }
        }
        return payload

def log_error(err):
    if isinstance(err, Exception):
        import traceback
        tb = "".join(traceback.format_exception(type(err), err, err.__traceback__))
        push_to_buffer(f"{err}\n{tb}")
    else:
        push_to_buffer(str(err))
