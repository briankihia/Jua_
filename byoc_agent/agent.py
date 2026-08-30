#!/usr/bin/env python3
"""
Kuzana BYOC Runner Agent
Runs inside customer VPC / private cloud.
Establishes an outbound-only WebSocket connection to the Kuzana Control Plane.
"""

import asyncio
import json
import logging
import os
import sys
from datetime import datetime

import websockets

from .config import config
from .rag_engine import BYOCRAGEngine

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [KUZANA-RUNNER] %(message)s",
)
log = logging.getLogger("byoc_runner")


class KuzanaBYOCAgent:
    def __init__(self):
        self.control_plane_url = config.control_plane_url.rstrip("/")
        self.tenant_token = config.tenant_token
        self.rag_engine = BYOCRAGEngine(
            data_dir=config.data_dir,
            docs_dir=config.docs_dir,
        )
        self.ws_url = self._build_ws_url()
        self.running = True

    def _build_ws_url(self) -> str:
        base = self.control_plane_url
        if base.startswith("https://"):
            ws_base = "wss://" + base[8:]
        elif base.startswith("http://"):
            ws_base = "ws://" + base[7:]
        else:
            ws_base = f"ws://{base}"
        return f"{ws_base}/api/v1/byoc/ws?token={self.tenant_token}"

    async def heartbeat_loop(self, websocket):
        """Periodically reports agent liveness, doc counts, and capabilities to Control Plane."""
        while self.running:
            try:
                total_docs = len(self.rag_engine.vector_store.docs)
                payload = {
                    "type": "heartbeat",
                    "agent_version": config.agent_version,
                    "total_docs": total_docs,
                    "capabilities": {
                        "llm_provider": config.llm_provider,
                        "llm_model": config.effective_model,
                        "storage": "local_vector_store",
                    },
                }
                await websocket.send(json.dumps(payload))
                await asyncio.sleep(config.heartbeat_interval_seconds)
            except asyncio.CancelledError:
                break
            except Exception as e:
                log.warning(f"Error in heartbeat: {e}")
                break

    async def handle_message(self, websocket, message_text: str):
        try:
            data = json.loads(message_text)
        except Exception as e:
            log.warning(f"Malformed message received: {e}")
            return

        action = data.get("action")
        job_id = data.get("job_id")

        if action == "query":
            query_str = data.get("query", "")
            user_ctx = data.get("user_context", {})
            scope = data.get("scope", "workspace")

            log.info(f"Processing query for user={user_ctx.get('name', 'unknown')}, job_id={job_id}")

            try:
                async for event_type, content, extra in self.rag_engine.query_stream(
                    question=query_str,
                    user_context=user_ctx,
                    scope=scope,
                    llm_provider=config.llm_provider,
                    api_key=config.effective_api_key,
                    model_name=config.effective_model,
                    base_url=config.llm_base_url,
                ):
                    if event_type == "token":
                        await websocket.send(json.dumps({
                            "job_id": job_id,
                            "type": "token",
                            "text": content,
                        }))
                    elif event_type == "done":
                        await websocket.send(json.dumps({
                            "job_id": job_id,
                            "type": "done",
                            "sources": extra.get("sources", []),
                            "stats": extra.get("stats", {}),
                        }))
                    elif event_type == "error":
                        await websocket.send(json.dumps({
                            "job_id": job_id,
                            "type": "error",
                            "message": content,
                        }))
            except Exception as e:
                log.error(f"Error during query execution: {e}")
                await websocket.send(json.dumps({
                    "job_id": job_id,
                    "type": "error",
                    "message": str(e),
                }))

    async def start(self):
        log.info("Starting Kuzana BYOC Runner Agent...")
        log.info(f"Connecting to Control Plane at: {self.control_plane_url}")
        
        # Scan docs at boot
        doc_count = self.rag_engine.scan_and_index_docs()
        log.info(f"Indexed {doc_count} local document chunks.")

        if not self.tenant_token:
            log.error("KUZANA_TENANT_TOKEN is not set. Please obtain a token from your Workspace Admin.")
            sys.exit(1)

        retry_delay = 2
        max_delay = 30

        while self.running:
            try:
                log.info(f"Connecting to tunnel: {self.ws_url.split('?')[0]}...")
                async with websockets.connect(self.ws_url, ping_interval=20, ping_timeout=20) as ws:
                    log.info(" Tunnel established successfully with Control Plane.")
                    retry_delay = 2  # reset delay on successful connection

                    # Start heartbeat task
                    heartbeat_task = asyncio.create_task(self.heartbeat_loop(ws))

                    try:
                        async for raw_msg in ws:
                            await self.handle_message(ws, raw_msg)
                    finally:
                        heartbeat_task.cancel()

            except websockets.exceptions.InvalidStatusCode as e:
                log.error(f"Authentication failed: Invalid status code {e.status_code}. Verify your KUZANA_TENANT_TOKEN.")
                await asyncio.sleep(retry_delay)
            except (websockets.exceptions.ConnectionClosed, ConnectionRefusedError, OSError) as e:
                log.warning(f"Connection lost ({e}). Retrying in {retry_delay}s...")
                await asyncio.sleep(retry_delay)
                retry_delay = min(retry_delay * 2, max_delay)
            except Exception as e:
                log.error(f"Unexpected error: {e}")
                await asyncio.sleep(retry_delay)
                retry_delay = min(retry_delay * 2, max_delay)


def main():
    agent = KuzanaBYOCAgent()
    try:
        asyncio.run(agent.start())
    except KeyboardInterrupt:
        log.info("Kuzana BYOC Runner stopped by user.")


if __name__ == "__main__":
    main()
