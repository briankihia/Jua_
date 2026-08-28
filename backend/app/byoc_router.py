import asyncio
import hashlib
import json
import logging
import secrets
from datetime import datetime, timezone
from typing import AsyncGenerator, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect, status
from sqlmodel import Session, select

from .auth import current_user
from .db import get_session
from .models import ClientDeployment, User, Workspace
from .schemas import ByocModeUpdate, ByocStatusResponse, ByocTokenResponse

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/byoc", tags=["byoc"])


def _now() -> datetime:
    return datetime.now(timezone.utc)


def hash_byoc_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_agent_token(workspace_id: int, session: Session) -> str:
    raw_secret = secrets.token_hex(24)
    token = f"kzn_byoc_{workspace_id}_{raw_secret}"
    token_hash = hash_byoc_token(token)

    deployment = session.exec(
        select(ClientDeployment).where(ClientDeployment.workspace_id == workspace_id)
    ).first()

    if not deployment:
        deployment = ClientDeployment(
            workspace_id=workspace_id,
            deployment_mode="byoc_agent",
            agent_token_hash=token_hash,
            agent_status="disconnected",
        )
        session.add(deployment)
    else:
        deployment.agent_token_hash = token_hash
        deployment.agent_status = "disconnected"
        session.add(deployment)

    session.commit()
    session.refresh(deployment)
    return token


def verify_agent_token(token: str, session: Session) -> Optional[int]:
    if not token or not token.startswith("kzn_byoc_"):
        return None
    try:
        parts = token.split("_")
        if len(parts) < 4:
            return None
        workspace_id = int(parts[2])
    except (ValueError, IndexError):
        return None

    token_hash = hash_byoc_token(token)
    deployment = session.exec(
        select(ClientDeployment).where(
            ClientDeployment.workspace_id == workspace_id,
            ClientDeployment.agent_token_hash == token_hash,
        )
    ).first()

    if deployment:
        return workspace_id
    return None


class ByocTunnelManager:
    """Manages persistent egress-only WebSocket connections from customer VPC agents."""

    def __init__(self):
        self._active_connections: Dict[int, WebSocket] = {}
        self._pending_jobs: Dict[str, asyncio.Queue] = {}
        self._lock = asyncio.Lock()

    async def connect(self, workspace_id: int, websocket: WebSocket):
        async with self._lock:
            if workspace_id in self._active_connections:
                old_ws = self._active_connections[workspace_id]
                try:
                    await old_ws.close(code=status.WS_1000_NORMAL_CLOSURE, reason="New agent connection established")
                except Exception:
                    pass
            self._active_connections[workspace_id] = websocket
            log.info(f"[BYOC.TUNNEL] Workspace {workspace_id} agent connected.")

    async def disconnect(self, workspace_id: int, websocket: WebSocket):
        async with self._lock:
            if self._active_connections.get(workspace_id) == websocket:
                del self._active_connections[workspace_id]
                log.info(f"[BYOC.TUNNEL] Workspace {workspace_id} agent disconnected.")

    def is_online(self, workspace_id: int) -> bool:
        return workspace_id in self._active_connections

    async def handle_agent_message(self, workspace_id: int, payload: dict, session: Session):
        msg_type = payload.get("type")
        job_id = payload.get("job_id")

        if msg_type == "heartbeat":
            deployment = session.exec(
                select(ClientDeployment).where(ClientDeployment.workspace_id == workspace_id)
            ).first()
            if deployment:
                deployment.agent_status = "online"
                deployment.last_heartbeat = _now()
                deployment.agent_version = payload.get("agent_version", deployment.agent_version)
                deployment.total_local_docs = payload.get("total_docs", deployment.total_local_docs)
                if "capabilities" in payload:
                    deployment.capabilities = json.dumps(payload["capabilities"])
                session.add(deployment)
                session.commit()
            return

        if job_id and job_id in self._pending_jobs:
            queue = self._pending_jobs[job_id]
            await queue.put(payload)

    async def dispatch_query_stream(
        self,
        workspace_id: int,
        job_id: str,
        query: str,
        user_context: dict,
        scope: str = "workspace",
        timeout_seconds: float = 60.0,
    ) -> AsyncGenerator[dict, None]:
        """Dispatches query request to the connected BYOC agent and yields streamed events."""
        ws = self._active_connections.get(workspace_id)
        if not ws:
            raise RuntimeError(f"BYOC Agent for workspace {workspace_id} is offline.")

        queue: asyncio.Queue = asyncio.Queue()
        self._pending_jobs[job_id] = queue

        payload = {
            "action": "query",
            "job_id": job_id,
            "query": query,
            "user_context": user_context,
            "scope": scope,
        }

        try:
            await ws.send_text(json.dumps(payload))
            start_time = asyncio.get_event_loop().time()

            while True:
                time_left = timeout_seconds - (asyncio.get_event_loop().time() - start_time)
                if time_left <= 0:
                    yield {"type": "error", "message": "BYOC Agent query timeout (no response within deadline)."}
                    break

                try:
                    event = await asyncio.wait_for(queue.get(), timeout=time_left)
                except asyncio.TimeoutError:
                    yield {"type": "error", "message": "BYOC Agent response timed out."}
                    break

                event_type = event.get("type")
                if event_type == "token":
                    yield {"type": "token", "text": event.get("text", "")}
                elif event_type == "done":
                    yield {
                        "type": "done",
                        "sources": event.get("sources", []),
                        "stats": event.get("stats", {}),
                    }
                    break
                elif event_type == "error":
                    yield {"type": "error", "message": event.get("message", "Error from BYOC Agent")}
                    break
        finally:
            self._pending_jobs.pop(job_id, None)


tunnel_manager = ByocTunnelManager()


# -----------------------------------------------------------------------------
# WebSocket Endpoint for Customer BYOC Agent
# -----------------------------------------------------------------------------
@router.websocket("/ws")
async def byoc_websocket_endpoint(websocket: WebSocket, token: Optional[str] = Query(None)):
    """Outbound WebSocket endpoint where customer VPC runners connect."""
    if not token:
        token = websocket.headers.get("x-byoc-token") or websocket.headers.get("authorization", "").replace("Bearer ", "")

    await websocket.accept()

    with get_session() as s:
        workspace_id = verify_agent_token(token, s)
        if not workspace_id:
            log.warning(f"[BYOC.WS] Rejected connection with invalid token.")
            await websocket.send_text(json.dumps({"type": "error", "message": "Unauthorized: Invalid BYOC Token"}))
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

        deployment = s.exec(
            select(ClientDeployment).where(ClientDeployment.workspace_id == workspace_id)
        ).first()
        if deployment:
            deployment.agent_status = "online"
            deployment.last_heartbeat = _now()
            s.add(deployment)
            s.commit()

    await tunnel_manager.connect(workspace_id, websocket)
    await websocket.send_text(
        json.dumps({"type": "connected", "workspace_id": workspace_id, "message": "Kuzana BYOC Tunnel Established."})
    )

    try:
        while True:
            data_text = await websocket.receive_text()
            try:
                msg = json.loads(data_text)
                with get_session() as s:
                    await tunnel_manager.handle_agent_message(workspace_id, msg, s)
            except json.JSONDecodeError:
                log.warning(f"[BYOC.WS] Non-JSON payload received from workspace {workspace_id}")
    except WebSocketDisconnect:
        log.info(f"[BYOC.WS] Agent disconnected for workspace {workspace_id}")
    except Exception as e:
        log.error(f"[BYOC.WS] Error in tunnel loop for workspace {workspace_id}: {e}")
    finally:
        await tunnel_manager.disconnect(workspace_id, websocket)
        with get_session() as s:
            dep = s.exec(
                select(ClientDeployment).where(ClientDeployment.workspace_id == workspace_id)
            ).first()
            if dep:
                dep.agent_status = "disconnected"
                s.add(dep)
                s.commit()


# -----------------------------------------------------------------------------
# Workspace Admin REST Endpoints
# -----------------------------------------------------------------------------
@router.get("/status", response_model=ByocStatusResponse)
def get_byoc_status(user: User = Depends(current_user)):
    """Returns the current deployment mode and live connection status for the workspace."""
    with get_session() as s:
        deployment = s.exec(
            select(ClientDeployment).where(ClientDeployment.workspace_id == user.workspace_id)
        ).first()

        is_connected = tunnel_manager.is_online(user.workspace_id)
        status_str = "online" if is_connected else (deployment.agent_status if deployment else "disconnected")

        caps = {}
        if deployment and deployment.capabilities:
            try:
                caps = json.loads(deployment.capabilities)
            except Exception:
                caps = {}

        return ByocStatusResponse(
            workspace_id=user.workspace_id,
            deployment_mode=deployment.deployment_mode if deployment else "managed",
            agent_status=status_str,
            agent_version=deployment.agent_version if deployment else "1.0.0",
            last_heartbeat=deployment.last_heartbeat if deployment else None,
            total_local_docs=deployment.total_local_docs if deployment else 0,
            capabilities=caps,
            has_token=bool(deployment and deployment.agent_token_hash),
        )


@router.post("/token", response_model=ByocTokenResponse)
def generate_token(user: User = Depends(current_user)):
    """Generates a new BYOC registration token for the workspace. Requires Admin role."""
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Only workspace admins can generate BYOC tokens.")

    with get_session() as s:
        token = generate_agent_token(user.workspace_id, s)
        return ByocTokenResponse(token=token, workspace_id=user.workspace_id)


@router.post("/mode", response_model=ByocStatusResponse)
def update_deployment_mode(body: ByocModeUpdate, user: User = Depends(current_user)):
    """Switches workspace deployment mode between 'managed' and 'byoc_agent'. Requires Admin role."""
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Only workspace admins can configure deployment mode.")

    mode = body.deployment_mode.lower()
    if mode not in ["managed", "byoc_agent", "privatelink"]:
        raise HTTPException(status_code=400, detail="Invalid deployment mode. Supported: 'managed', 'byoc_agent'.")

    with get_session() as s:
        deployment = s.exec(
            select(ClientDeployment).where(ClientDeployment.workspace_id == user.workspace_id)
        ).first()

        if not deployment:
            deployment = ClientDeployment(
                workspace_id=user.workspace_id,
                deployment_mode=mode,
                agent_status="disconnected",
            )
            s.add(deployment)
        else:
            deployment.deployment_mode = mode
            s.add(deployment)

        s.commit()
        s.refresh(deployment)

        caps = {}
        if deployment.capabilities:
            try:
                caps = json.loads(deployment.capabilities)
            except Exception:
                caps = {}

        is_connected = tunnel_manager.is_online(user.workspace_id)
        status_str = "online" if is_connected else deployment.agent_status

        return ByocStatusResponse(
            workspace_id=user.workspace_id,
            deployment_mode=deployment.deployment_mode,
            agent_status=status_str,
            agent_version=deployment.agent_version,
            last_heartbeat=deployment.last_heartbeat,
            total_local_docs=deployment.total_local_docs,
            capabilities=caps,
            has_token=bool(deployment.agent_token_hash),
        )
