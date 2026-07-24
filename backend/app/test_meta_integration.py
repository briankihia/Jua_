import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import json
from fastapi.testclient import TestClient
from sqlmodel import select

from app.main import app
from app.db import get_session, init_db
from app.models import Workspace, User, Document, MetaIntegrationConfig, MetaLeadLog
from app.meta_router import format_meta_lead_to_markdown


def test_meta_lead_markdown_formatting():
    field_data = [
        {"name": "full_name", "values": ["Alex Johnson"]},
        {"name": "email", "values": ["alex@company.com"]},
        {"name": "company_size", "values": ["50-200 employees"]},
        {"name": "primary_interest", "values": ["Enterprise AI Search"]}
    ]

    md_text = format_meta_lead_to_markdown(
        leadgen_id="lead_1001",
        form_id="form_2002",
        ad_id="ad_3003",
        field_data=field_data,
        created_time="2026-07-24T14:00:00Z"
    )

    assert "# Meta Lead Submission: Form form_2002" in md_text
    assert "- **Lead ID:** lead_1001" in md_text
    assert "- **Full Name:** Alex Johnson" in md_text
    assert "- **Company Size:** 50-200 employees" in md_text


def test_meta_webhook_challenge():
    init_db()
    client = TestClient(app)

    with get_session() as session:
        ws = session.exec(select(Workspace)).first()
        if not ws:
            ws = Workspace(name="Test Meta Workspace")
            session.add(ws)
            session.commit()
            session.refresh(ws)

        config = session.exec(select(MetaIntegrationConfig).where(MetaIntegrationConfig.workspace_id == ws.id)).first()
        if not config:
            config = MetaIntegrationConfig(workspace_id=ws.id, verify_token="test_token_123")
            session.add(config)
            session.commit()
            session.refresh(config)

        ws_id = ws.id
        token = config.verify_token

    # Test GET handshake verification
    res = client.get(
        f"/api/v1/integrations/meta/webhook?workspace_id={ws_id}&hub.mode=subscribe&hub.verify_token={token}&hub.challenge=CHALLENGE_ACCEPTED_99"
    )
    assert res.status_code == 200
    assert res.text == "CHALLENGE_ACCEPTED_99"


def test_meta_lead_webhook_and_deduplication():
    init_db()
    client = TestClient(app)

    with get_session() as session:
        ws = session.exec(select(Workspace)).first()
        ws_id = ws.id

    payload1 = {
        "object": "page",
        "entry": [
            {
                "id": "page_123",
                "time": 1700000000,
                "changes": [
                    {
                        "field": "leadgen",
                        "value": {
                            "leadgen_id": "meta_lead_unique_777",
                            "form_id": "form_enterprise_ad",
                            "ad_id": "ad_carousel_99",
                            "created_time": "2026-07-24T14:00:00Z",
                            "field_data": [
                                {"name": "full_name", "values": ["Jane Lead"]},
                                {"name": "email", "values": ["jane@enterprise.io"]}
                            ]
                        }
                    }
                ]
            }
        ]
    }

    # First POST submission
    res1 = client.post(f"/api/v1/integrations/meta/webhook?workspace_id={ws_id}", json=payload1)
    assert res1.status_code == 200, res1.text
    data1 = res1.json()
    assert data1["status"] == "success"
    assert data1["synced_count"] == 1
    doc_id1 = data1["leads"][0]["doc_id"]

    # Verify document and lead log created
    with get_session() as session:
        doc1 = session.get(Document, doc_id1)
        assert doc1 is not None
        assert "Jane Lead" in doc1.content

        log1 = session.exec(select(MetaLeadLog).where(MetaLeadLog.leadgen_id == "meta_lead_unique_777")).first()
        assert log1 is not None

    # Second POST submission with same leadgen_id (Deduplication check)
    res2 = client.post(f"/api/v1/integrations/meta/webhook?workspace_id={ws_id}", json=payload1)
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["synced_count"] == 0, "Deduplication failed: re-indexed duplicate leadgen_id"

    print("ALL META BUSINESS WEBHOOK TESTS AND DEDUPLICATION ASSERTIONS PASSED!")


if __name__ == "__main__":
    test_meta_lead_markdown_formatting()
    test_meta_webhook_challenge()
    test_meta_lead_webhook_and_deduplication()
