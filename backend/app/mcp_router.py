import asyncio
import json
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlmodel import select

from .auth import current_user
from .db import get_session
from .models import User, Workspace
from .config import settings

router = APIRouter()

# Store active SSE queues
active_sessions: dict[str, asyncio.Queue] = {}

def get_mcp_user(
    authorization: Optional[str] = Header(default=None),
    token: Optional[str] = Query(default=None)
) -> User:
    actual_token = None
    if authorization and authorization.lower().startswith("bearer "):
        actual_token = authorization.split(" ", 1)[1]
    elif token:
        actual_token = token
        
    if not actual_token:
        raise HTTPException(status_code=401, detail="Missing authentication token.")
        
    # Re-use existing current_user logic by passing a mocked bearer header
    mocked_header = f"Bearer {actual_token}"
    return current_user(authorization=mocked_header)

TOOLS = [
    {
        "name": "query_brain",
        "description": "Query Kuzana-Brain's company knowledge base. Returns grounded answers with citations.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "question": {"type": "string", "description": "The plain-text question to ask the company knowledge base."}
            },
            "required": ["question"]
        }
    },
    {
        "name": "sync_document",
        "description": "Upload or sync a document to the Kuzana-Brain knowledge base.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "filename": {"type": "string", "description": "Name of the file to sync (e.g., 'travel_policy.md')"},
                "content": {"type": "string", "description": "The raw text or markdown content of the document."}
            },
            "required": ["filename", "content"]
        }
    },
    {
        "name": "check_credits",
        "description": "Check the current credit balance of the Kuzana-Brain workspace.",
        "sa_type": "object",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    }
]

@router.get("/sse")
async def mcp_sse(
    authorization: Optional[str] = Header(default=None),
    token: Optional[str] = Query(default=None),
    user: User = Depends(get_mcp_user)
):
    session_id = str(uuid.uuid4())
    queue = asyncio.Queue()
    active_sessions[session_id] = queue
    
    actual_token = None
    if authorization and authorization.lower().startswith("bearer "):
        actual_token = authorization.split(" ", 1)[1]
    elif token:
        actual_token = token
        
    async def event_generator():
        try:
            # Yield initial endpoint URL to tell client where to send POSTs
            endpoint_url = f"/mcp/messages?session_id={session_id}"
            if actual_token:
                endpoint_url += f"&token={actual_token}"
            yield f"event: endpoint\ndata: {endpoint_url}\n\n"
            
            while True:
                try:
                    # Wait for JSON-RPC response messages from the POST queue
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"event: message\ndata: {json.dumps(msg)}\n\n"
                    queue.task_done()
                except asyncio.TimeoutError:
                    # Send an empty comment line as a keep-alive
                    yield ": ping\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            active_sessions.pop(session_id, None)

    return StreamingResponse(event_generator(), media_type="text/event-stream")

@router.post("/messages")
async def mcp_messages(
    request: Request,
    session_id: str = Query(...),
    user: User = Depends(get_mcp_user)
):
    if session_id not in active_sessions:
        raise HTTPException(status_code=404, detail="Active MCP session not found.")
        
    body = await request.json()
    req_id = body.get("id")
    method = body.get("method")
    
    response = {"jsonrpc": "2.0", "id": req_id}
    
    if method == "initialize":
        response["result"] = {
            "protocolVersion": "2024-11-05",
            "capabilities": {
                "tools": {}
            },
            "serverInfo": {
                "name": "kuzana-brain-mcp-sse",
                "version": "1.0.0"
            }
        }
    elif method == "tools/list":
        response["result"] = {
            "tools": TOOLS
        }
    elif method == "tools/call":
        params = body.get("params", {})
        tool_name = params.get("name")
        arguments = params.get("arguments", {})
        
        result = {"content": []}
        
        # Enforce agent scoped authorization
        from .auth import check_agent_scope
        
        if tool_name == "query_brain":
            check_agent_scope(user, "read")
            from .main import query as run_query
            from .schemas import QueryRequest
            try:
                # Call query endpoint in worker thread to avoid blocking the event loop
                res = await asyncio.to_thread(
                    run_query,
                    QueryRequest(question=arguments.get("question", "")),
                    user=user
                )
                answer = res.answer
                sources = res.sources
                output = f"Answer:\n{answer}\n\nSources/Citations:\n"
                for s in sources:
                    output += f"- [{s.n}] {s.source} (loc: {s.loc}, similarity: {s.similarity})\n"
                result = {"content": [{"type": "text", "text": output}]}
            except Exception as e:
                result = {"content": [{"type": "text", "text": f"Error: {e}"}], "isError": True}
                
        elif tool_name == "sync_document":
            check_agent_scope(user, "write")
            from .main import sync_vault as run_sync
            from .schemas import SyncRequest, SyncFile
            try:
                sync_file = SyncFile(path=arguments.get("filename", ""), content=arguments.get("content", ""))
                sync_request = SyncRequest(files=[sync_file])
                # Call sync endpoint in worker thread to avoid blocking the event loop
                res = await asyncio.to_thread(
                    run_sync,
                    sync_request,
                    user=user
                )
                output = f"Sync successful. Synced count: {res.get('synced_count', 0)}. Updated document IDs: {res.get('updated_doc_ids', [])}."
                result = {"content": [{"type": "text", "text": output}]}
            except Exception as e:
                result = {"content": [{"type": "text", "text": f"Error: {e}"}], "isError": True}
                
        elif tool_name == "check_credits":
            check_agent_scope(user, "read")
            
            def db_check_credits():
                with get_session() as s:
                    ws = s.get(Workspace, user.workspace_id)
                    credits = ws.credit_balance if ws else 0
                    return ws.name if ws else 'Unknown', credits
            
            try:
                # Call DB operation in worker thread to avoid blocking the event loop
                ws_name, credits = await asyncio.to_thread(db_check_credits)
                result = {"content": [{"type": "text", "text": f"Workspace: {ws_name}, Credits: {credits}"}]}
            except Exception as e:
                result = {"content": [{"type": "text", "text": f"Error: {e}"}], "isError": True}
        else:
            result = {"content": [{"type": "text", "text": f"Error: Tool '{tool_name}' not found."}], "isError": True}
            
        response["result"] = result
    else:
        response["error"] = {
            "code": -32601,
            "message": f"Method '{method}' not supported."
        }
        
    # Push JSON-RPC response to the corresponding client's SSE queue
    active_sessions[session_id].put_nowait(response)
    return {"status": "accepted"}
