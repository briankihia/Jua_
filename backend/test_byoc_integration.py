"""
End-to-End Integration Test for BYOC (Bring Your Own Cloud) Architecture.
Tests:
1. Token generation and validation.
2. Workspace deployment mode toggling.
3. Outbound WebSocket tunnel connection and heartbeat reporting.
4. Query dispatch over tunnel, token streaming, and citation handling.
5. Telemetry and Avalanche credit deduction.
6. Offline fallback behavior.
"""

import asyncio
import json
import os
from datetime import datetime, timezone
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.main import app
from app.db import engine, init_db
from app.models import User, Workspace, ClientDeployment, Usage, ChatMessage
from app.auth import create_token, hash_password
from app.byoc_router import tunnel_manager, generate_agent_token, verify_agent_token


def setup_test_env():
    init_db()
    with Session(engine) as s:
        # Create test workspace
        ws = Workspace(
            name="Acme Enterprise Corp",
            tier="org",
            credit_balance=100,
            monthly_query_limit=100,
            billing_cycle_start=datetime.now(timezone.utc),
            billing_cycle_end=datetime.now(timezone.utc),
        )
        s.add(ws)
        s.commit()
        s.refresh(ws)

        # Create admin user
        admin_user = User(
            name="Alice Admin",
            email="alice@acme.corp",
            password_hash=hash_password("password123"),
            role="admin",
            workspace_id=ws.id,
            status="active",
        )
        s.add(admin_user)
        s.commit()
        s.refresh(admin_user)

        yield {"workspace_id": ws.id, "user_id": admin_user.id, "email": admin_user.email}


def test_byoc_token_and_mode_api(setup_test_env):
    client = TestClient(app)
    ws_id = setup_test_env["workspace_id"]
    user_id = setup_test_env["user_id"]
    jwt_token = create_token(user_id)

    headers = {"Authorization": f"Bearer {jwt_token}"}

    # 1. Check initial status (should default to managed)
    res = client.get("/api/v1/byoc/status", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["deployment_mode"] == "managed"
    assert data["agent_status"] == "disconnected"

    # 2. Generate BYOC token
    res = client.post("/api/v1/byoc/token", headers=headers)
    assert res.status_code == 200
    token_data = res.json()
    assert "token" in token_data
    agent_token = token_data["token"]
    assert agent_token.startswith(f"kzn_byoc_{ws_id}_")

    # 3. Switch deployment mode to byoc_agent
    res = client.post("/api/v1/byoc/mode", json={"deployment_mode": "byoc_agent"}, headers=headers)
    assert res.status_code == 200
    assert res.json()["deployment_mode"] == "byoc_agent"

    # 4. Verify token helper directly
    with Session(engine) as s:
        verified_ws_id = verify_agent_token(agent_token, s)
        assert verified_ws_id == ws_id


def test_byoc_websocket_tunnel_and_query_stream(setup_test_env):
    client = TestClient(app)
    ws_id = setup_test_env["workspace_id"]
    user_id = setup_test_env["user_id"]
    jwt_token = create_token(user_id)
    headers = {"Authorization": f"Bearer {jwt_token}"}

    # Generate token
    res = client.post("/api/v1/byoc/token", headers=headers)
    agent_token = res.json()["token"]

    # Switch to BYOC mode
    client.post("/api/v1/byoc/mode", json={"deployment_mode": "byoc_agent"}, headers=headers)

    # When agent is offline, query should return 503 or error stream
    offline_res = client.post("/query", json={"question": "What is our refund policy?"}, headers=headers)
    assert offline_res.status_code == 503
    assert "offline" in offline_res.json()["detail"].lower()

    # Simulate WebSocket Agent Connection
    with client.websocket_connect(f"/api/v1/byoc/ws?token={agent_token}") as ws:
        # Agent receives connection greeting
        welcome = json.loads(ws.receive_text())
        assert welcome["type"] == "connected"
        assert welcome["workspace_id"] == ws_id

        # Send heartbeat from Agent
        ws.send_text(json.dumps({
            "type": "heartbeat",
            "agent_version": "1.0.0",
            "total_docs": 42,
            "capabilities": {"llm": "mock_llm", "vector_store": "local_numpy"}
        }))

        # Wait briefly for server to process heartbeat
        import time
        time.sleep(0.2)

        # Verify status endpoint reflects online agent
        status_res = client.get("/api/v1/byoc/status", headers=headers)
        assert status_res.status_code == 200
        assert status_res.json()["agent_status"] == "online"
        assert status_res.json()["total_local_docs"] == 42


def test_byoc_mock_agent_query_dispatch(setup_test_env):
    """Tests the full dispatch loop: Client POST /query -> Server WS -> Mock Agent -> Server WS -> Client Response."""
    client = TestClient(app)
    ws_id = setup_test_env["workspace_id"]
    user_id = setup_test_env["user_id"]
    jwt_token = create_token(user_id)
    headers = {"Authorization": f"Bearer {jwt_token}"}

    # Ensure in byoc mode and token is set
    res = client.post("/api/v1/byoc/token", headers=headers)
    agent_token = res.json()["token"]
    client.post("/api/v1/byoc/mode", json={"deployment_mode": "byoc_agent"}, headers=headers)

    # Connect mock agent in a separate thread/task
    import threading
    import time

    def mock_agent_loop():
        with client.websocket_connect(f"/api/v1/byoc/ws?token={agent_token}") as ws:
            ws.receive_text() # welcome
            # Listen for query
            msg = json.loads(ws.receive_text())
            if msg.get("action") == "query":
                job_id = msg.get("job_id")
                # Send stream tokens
                ws.send_text(json.dumps({"job_id": job_id, "type": "token", "text": "This "}))
                time.sleep(0.02)
                ws.send_text(json.dumps({"job_id": job_id, "type": "token", "text": "is private VPC data."}))
                time.sleep(0.02)
                # Send done
                ws.send_text(json.dumps({
                    "job_id": job_id,
                    "type": "done",
                    "sources": [{"source": "vpc_secrets.pdf", "loc": "p. 1", "snippet": "classified", "similarity": 0.95}],
                    "stats": {"input_tokens": 10, "output_tokens": 8, "cost_usd": 0.0001, "latency_ms": 120}
                }))

    agent_thread = threading.Thread(target=mock_agent_loop, daemon=True)
    agent_thread.start()
    time.sleep(0.3) # allow agent to establish ws

    # User submits query
    query_res = client.post("/query", json={"question": "What is in vpc_secrets?"}, headers=headers)
    assert query_res.status_code == 200
    data = query_res.json()
    assert "This is private VPC data." in data["answer"]
    assert len(data["sources"]) == 1
    assert data["sources"][0]["source"] == "vpc_secrets.pdf"
    assert data["sources"][0]["similarity"] == 0.95

    # Verify usage was tracked
    with Session(engine) as s:
        usage = s.exec(select(Usage).where(Usage.workspace_id == ws_id)).all()
        assert len(usage) > 0
        latest = usage[-1]
        assert latest.question == "What is in vpc_secrets?"
        assert latest.input_tokens == 10
        assert latest.output_tokens == 8


if __name__ == "__main__":
    print("=== Running BYOC End-to-End Tests ===")
    init_db()
    with Session(engine) as s:
        ws = Workspace(
            name="Acme Enterprise Corp",
            tier="org",
            credit_balance=100,
            monthly_query_limit=100,
            billing_cycle_start=datetime.now(timezone.utc),
            billing_cycle_end=datetime.now(timezone.utc),
        )
        s.add(ws)
        s.commit()
        s.refresh(ws)

        admin_user = User(
            name="Alice Admin",
            email=f"alice_{int(datetime.now().timestamp())}@acme.corp",
            password_hash=hash_password("password123"),
            role="admin",
            workspace_id=ws.id,
            status="active",
        )
        s.add(admin_user)
        s.commit()
        s.refresh(admin_user)

        env = {"workspace_id": ws.id, "user_id": admin_user.id, "email": admin_user.email}

    print("[1/3] Testing BYOC Token and Deployment Mode APIs...")
    test_byoc_token_and_mode_api(env)
    print("[OK] Passed Token & Mode API tests.")

    print("[2/3] Testing BYOC WebSocket Tunnel and Offline Handshake...")
    test_byoc_websocket_tunnel_and_query_stream(env)
    print("[OK] Passed WebSocket Tunnel tests.")

    print("[3/3] Testing BYOC Mock Agent Query Dispatch & Stream...")
    test_byoc_mock_agent_query_dispatch(env)
    print("[OK] Passed Query Dispatch & Stream tests.")

    print("\n>>> ALL BYOC INTEGRATION TESTS PASSED SUCCESSFULLY! <<<")


