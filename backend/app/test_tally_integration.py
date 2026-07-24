import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import json
from fastapi.testclient import TestClient

from sqlmodel import select, Session, SQLModel, create_engine

from sqlmodel.pool import StaticPool

from app.main import app
from app.db import get_session, init_db
from app.models import Workspace, User, Document, TallyIntegrationConfig, TallySubmissionLog
from app.tally_router import format_tally_payload_to_markdown



def test_tally_payload_formatting():
    payload = {
        "eventId": "evt_test123",
        "eventType": "FORM_RESPONSE",
        "createdAt": "2026-07-24T12:00:00.000Z",
        "data": {
            "responseId": "resp_987654",
            "formId": "form_abc123",
            "formName": "Customer Feedback Survey",
            "fields": [
                {"label": "Customer Name", "value": "Alice Smith"},
                {"label": "Feedback Rating", "value": "5 Stars"},
                {"label": "Comments", "value": "Awesome product performance!"}
            ]
        }
    }

    form_name, response_id, md_text = format_tally_payload_to_markdown(payload)

    assert form_name == "Customer Feedback Survey"
    assert response_id == "resp_987654"
    assert "# Tally Form Response: Customer Feedback Survey" in md_text
    assert "- **Customer Name:** Alice Smith" in md_text
    assert "- **Comments:** Awesome product performance!" in md_text


def test_tally_webhook_and_deduplication():
    init_db()
    client = TestClient(app)


    # 1. Setup workspace & admin user
    with get_session() as session:
        ws = session.exec(select(Workspace)).first()
        if not ws:
            ws = Workspace(name="Test Tally Workspace")
            session.add(ws)
            session.commit()
            session.refresh(ws)

        admin = session.exec(select(User).where(User.workspace_id == ws.id, User.role == "admin")).first()
        if not admin:
            admin = User(name="Admin", email="admin_tally@test.com", workspace_id=ws.id, role="admin")
            session.add(admin)
            session.commit()
            session.refresh(admin)

        ws_id = ws.id

    # 2. First Webhook Submission
    payload1 = {
        "eventId": "evt_001",
        "eventType": "FORM_RESPONSE",
        "createdAt": "2026-07-24T12:00:00Z",
        "data": {
            "responseId": "resp_test_dedup_100",
            "formId": "form_bug_report",
            "formName": "Bug Report Form",
            "fields": [
                {"label": "Reporter Name", "value": "Bob Developer"},
                {"label": "Bug Description", "value": "Button alignment shifted on mobile screens."}
            ]
        }
    }

    res1 = client.post(
        f"/api/v1/integrations/tally/webhook?workspace_id={ws_id}",
        json=payload1
    )
    assert res1.status_code == 200, res1.text
    data1 = res1.json()
    assert data1["status"] == "success"
    doc_id1 = data1["doc_id"]

    # Verify Document and Log created
    with get_session() as session:
        doc1 = session.get(Document, doc_id1)
        assert doc1 is not None
        assert "Bob Developer" in doc1.content
        assert "Button alignment shifted" in doc1.content

        log1 = session.exec(select(TallySubmissionLog).where(TallySubmissionLog.response_id == "resp_test_dedup_100")).first()
        assert log1 is not None
        assert log1.doc_id == doc_id1

    # 3. Second Webhook Submission (Same responseId with updated info for deduplication)
    payload2 = {
        "eventId": "evt_002",
        "eventType": "FORM_RESPONSE",
        "createdAt": "2026-07-24T12:05:00Z",
        "data": {
            "responseId": "resp_test_dedup_100",  # Same responseId
            "formId": "form_bug_report",
            "formName": "Bug Report Form",
            "fields": [
                {"label": "Reporter Name", "value": "Bob Developer"},
                {"label": "Bug Description", "value": "Button alignment shifted on mobile screens - RESOLVED in v2.1."}
            ]
        }
    }

    res2 = client.post(
        f"/api/v1/integrations/tally/webhook?workspace_id={ws_id}",
        json=payload2
    )
    assert res2.status_code == 200, res2.text
    data2 = res2.json()
    assert data2["doc_id"] == doc_id1, "Deduplication failed: created a new doc instead of updating existing doc"

    # Verify updated content
    with get_session() as session:
        doc2 = session.get(Document, doc_id1)
        assert "RESOLVED in v2.1" in doc2.content

        # Verify only 1 doc exists for this response
        matching_docs = session.exec(
            select(Document).where(Document.source == "Tally: Bug Report Form (resp_test_dedup_100)")
        ).all()
        assert len(matching_docs) == 1

    print("ALL TALLY WEBHOOK TESTS AND DEDUPLICATION ASSERTIONS PASSED!")



if __name__ == "__main__":
    test_tally_payload_formatting()
    test_tally_webhook_and_deduplication()
