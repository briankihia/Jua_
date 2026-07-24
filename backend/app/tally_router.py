import hmac
import hashlib
import json
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response, Query
from fastapi.responses import JSONResponse
from sqlmodel import select

from .db import get_session
from .auth import current_user
from .models import User, Document, Workspace, Department, TallyIntegrationConfig, TallySubmissionLog
import app.rag as rag

router = APIRouter(prefix="/api/v1/integrations/tally", tags=["Tally Integration"])



def format_tally_payload_to_markdown(payload: dict) -> tuple[str, str, str]:
    """
    Parses Tally payload into (form_name, response_id, markdown_text).
    """
    data = payload.get("data", {})
    form_name = data.get("formName", "Untitled Form")
    form_id = data.get("formId", "unknown_form")
    response_id = data.get("responseId", payload.get("eventId", f"resp_{int(datetime.now(timezone.utc).timestamp())}"))
    created_at = data.get("createdAt", payload.get("createdAt", datetime.now(timezone.utc).isoformat()))

    fields = data.get("fields", [])
    
    md_lines = [
        f"# Tally Form Response: {form_name}",
        f"- **Form ID:** {form_id}",
        f"- **Response ID:** {response_id}",
        f"- **Submitted At:** {created_at}",
        "",
        "## Form Submissions & Answers",
    ]

    for field in fields:
        label = field.get("label") or field.get("question") or field.get("key") or "Question"
        val = field.get("value")
        
        if val is None or val == "":
            val_str = "*No response*"
        elif isinstance(val, list):
            val_str = ", ".join(str(v) for v in val)
        elif isinstance(val, dict):
            val_str = json.dumps(val)
        else:
            val_str = str(val)
            
        md_lines.append(f"- **{label}:** {val_str}")

    return form_name, response_id, "\n".join(md_lines)


@router.post("/webhook")
async def handle_tally_webhook(
    request: Request,
    workspace_id: int = Query(...),
    secret: Optional[str] = Query(None)
):
    """
    Public webhook receiver for Tally Forms.
    Parses submission, formats to markdown, updates or creates Document, and re-indexes vector store.
    """
    raw_body = await request.body()
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    with get_session() as session:
        # Verify workspace exists
        ws = session.get(Workspace, workspace_id)
        if not ws:
            raise HTTPException(status_code=404, detail="Workspace not found.")

        # Load workspace Tally config
        config = session.exec(
            select(TallyIntegrationConfig).where(TallyIntegrationConfig.workspace_id == workspace_id)
        ).first()

        if config and not config.is_active:
            return JSONResponse(status_code=200, content={"status": "ignored", "reason": "Tally integration is inactive."})

        # Secret validation if configured
        configured_secret = config.webhook_secret if config else None
        if configured_secret:
            # Check secret in query or signature header
            sig_header = request.headers.get("tally-signature") or request.headers.get("x-tally-signature")
            valid = False
            if secret and secret == configured_secret:
                valid = True
            elif sig_header:
                # Signature calculation if Tally uses HMAC
                computed = hmac.new(configured_secret.encode(), raw_body, hashlib.sha256).hexdigest()
                if hmac.compare_digest(computed, sig_header):
                    valid = True
            if not valid:
                raise HTTPException(status_code=401, detail="Invalid webhook signature or secret.")

        # Find designated system uploader (admin of the workspace)
        admin_user = session.exec(
            select(User).where(User.workspace_id == workspace_id, User.role == "admin")
        ).first()
        uploader_id = admin_user.id if admin_user else 1

        # Format markdown
        form_name, response_id, markdown_content = format_tally_payload_to_markdown(payload)
        source_name = f"Tally: {form_name} ({response_id})"
        content_hash = hashlib.sha256(markdown_content.encode("utf-8")).hexdigest()

        dept_id = config.department_id if config else None
        visibility = config.default_visibility if config else "workspace"

        # Check for existing document for deduplication (by matching source name)
        existing_doc = session.exec(
            select(Document).where(
                Document.workspace_id == workspace_id,
                Document.source == source_name
            )
        ).first()

        if existing_doc:
            # Update existing document
            existing_doc.content = markdown_content
            existing_doc.content_hash = content_hash
            existing_doc.department_id = dept_id
            existing_doc.visibility = visibility
            session.add(existing_doc)
            session.commit()
            session.refresh(existing_doc)
            doc = existing_doc
        else:
            # Create new document
            doc = Document(
                workspace_id=workspace_id,
                uploader_id=uploader_id,
                source=source_name,
                visibility=visibility,
                department_id=dept_id,
                content=markdown_content,
                content_hash=content_hash,
            )
            session.add(doc)
            session.commit()
            session.refresh(doc)

        # Synchronously index the document into vector store
        raw_bytes = markdown_content.encode("utf-8")
        filename = f"{source_name.replace(':', '_').replace(' ', '_')}.md"
        n_chunks = rag.index_document(
            doc_id=doc.id,
            workspace_id=workspace_id,
            uploader_id=uploader_id,
            source=source_name,
            visibility=visibility,
            is_personal=False,
            raw=raw_bytes,
            filename=filename,
        )

        doc.n_chunks = n_chunks
        session.add(doc)
        
        # Log submission
        log_entry = session.exec(
            select(TallySubmissionLog).where(
                TallySubmissionLog.workspace_id == workspace_id,
                TallySubmissionLog.response_id == response_id
            )
        ).first()

        form_id = payload.get("data", {}).get("formId", "unknown")
        if not log_entry:
            log_entry = TallySubmissionLog(
                workspace_id=workspace_id,
                form_id=form_id,
                form_name=form_name,
                response_id=response_id,
                doc_id=doc.id,
                status="synced"
            )
            session.add(log_entry)
        else:
            log_entry.status = "synced"
            log_entry.doc_id = doc.id
            session.add(log_entry)

        session.commit()
        from app.main import resolve_all_workspace_links
        resolve_all_workspace_links(session, workspace_id)


        return JSONResponse(
            status_code=200,
            content={
                "status": "success",
                "message": f"Successfully indexed {n_chunks} chunks for Tally submission.",
                "doc_id": doc.id,
                "response_id": response_id
            }
        )


@router.get("/config")
def get_tally_config(user: User = Depends(current_user)):
    """Fetch workspace Tally configuration and recent submission logs."""
    if user.role not in ["admin", "management"]:
        raise HTTPException(status_code=403, detail="Only admins or management can access integration settings.")

    with get_session() as session:
        config = session.exec(
            select(TallyIntegrationConfig).where(TallyIntegrationConfig.workspace_id == user.workspace_id)
        ).first()

        if not config:
            import secrets
            config = TallyIntegrationConfig(
                workspace_id=user.workspace_id,
                webhook_secret=secrets.token_urlsafe(16),
                default_visibility="workspace",
                is_active=True
            )
            session.add(config)
            session.commit()
            session.refresh(config)

        logs = session.exec(
            select(TallySubmissionLog)
            .where(TallySubmissionLog.workspace_id == user.workspace_id)
            .order_by(TallySubmissionLog.created_at.desc())
            .limit(20)
        ).all()

        departments = session.exec(
            select(Department).where(Department.workspace_id == user.workspace_id)
        ).all()

        return {
            "config": {
                "id": config.id,
                "workspace_id": config.workspace_id,
                "webhook_secret": config.webhook_secret,
                "department_id": config.department_id,
                "default_visibility": config.default_visibility,
                "is_active": config.is_active,
                "created_at": config.created_at.isoformat() if config.created_at else None,
            },
            "departments": [{"id": d.id, "name": d.name} for d in departments],
            "logs": [
                {
                    "id": l.id,
                    "form_id": l.form_id,
                    "form_name": l.form_name,
                    "response_id": l.response_id,
                    "doc_id": l.doc_id,
                    "status": l.status,
                    "created_at": l.created_at.isoformat() if l.created_at else None,
                }
                for l in logs
            ]
        }


@router.post("/config")
def update_tally_config(
    payload: dict,
    user: User = Depends(current_user)
):
    """Update workspace Tally integration configuration."""
    if user.role not in ["admin", "management"]:
        raise HTTPException(status_code=403, detail="Only admins or management can update integration settings.")

    with get_session() as session:
        config = session.exec(
            select(TallyIntegrationConfig).where(TallyIntegrationConfig.workspace_id == user.workspace_id)
        ).first()

        if not config:
            config = TallyIntegrationConfig(workspace_id=user.workspace_id)

        if "webhook_secret" in payload:
            config.webhook_secret = str(payload["webhook_secret"])
        if "department_id" in payload:
            config.department_id = payload["department_id"]
        if "default_visibility" in payload:
            config.default_visibility = str(payload["default_visibility"])
        if "is_active" in payload:
            config.is_active = bool(payload["is_active"])

        session.add(config)
        session.commit()
        session.refresh(config)

        return {"status": "success", "config": config}
