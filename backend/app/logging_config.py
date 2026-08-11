"""Structured JSON logging configuration.

Call configure_logging() once at application startup (in main.py's @app.on_event('startup')).
After that, every module can do:

    import logging
    log = logging.getLogger(__name__)
    log.info("my message", extra={"key": "value"})

All log records are emitted as a single JSON line, making them easy to query in
Render / Railway / any log aggregator.
"""
from __future__ import annotations
import json
import logging
import time
from typing import Any


class _JsonFormatter(logging.Formatter):
    """Emit each log record as a compact JSON line."""

    def format(self, record: logging.LogRecord) -> str:  # type: ignore[override]
        payload: dict[str, Any] = {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(record.created)),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        # Merge any extra= fields passed by the caller
        skip = logging.LogRecord.__dict__.keys() | {
            "message", "asctime", "args", "msg", "exc_info", "exc_text",
            "stack_info", "lineno", "filename", "funcName", "pathname",
            "module", "msecs", "relativeCreated", "thread", "threadName",
            "processName", "process", "taskName",
        }
        for k, v in record.__dict__.items():
            if k not in skip:
                payload[k] = v
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Wire up JSON logging for the whole application. Safe to call multiple times."""
    root = logging.getLogger()
    if any(isinstance(h, logging.StreamHandler) and isinstance(h.formatter, _JsonFormatter)
           for h in root.handlers):
        return  # already configured

    handler = logging.StreamHandler()
    handler.setFormatter(_JsonFormatter())
    root.addHandler(handler)
    root.setLevel(getattr(logging, level.upper(), logging.INFO))

    # Silence noisy third-party loggers
    for noisy in ("httpx", "httpcore", "anthropic", "openai", "sqlalchemy.engine"):
        logging.getLogger(noisy).setLevel(logging.WARNING)

    logging.getLogger(__name__).info("logging configured", extra={"level": level})
