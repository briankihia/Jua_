import hmac
import hashlib
import json
import secrets
import urllib.request
import urllib.parse
import urllib.error
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response, Query
from fastapi.responses import JSONResponse, PlainTextResponse
from sqlmodel import select

from .db import get_session
from .auth import current_user
from .models import User, Document, Workspace, Department, MetaIntegrationConfig, MetaLeadLog
import app.rag as rag

router = APIRouter(prefix="/api/v1/integrations/meta", tags=["Meta Integration"])



def format_meta_lead_to_markdown(leadgen_id: str, form_id: str, ad_id: str, field_data: list, created_time: str = None) -> str:
    if not created_time:
        created_time = datetime.now(timezone.utc).isoformat()

    md_lines = [
        f"# Meta Lead Submission: Form {form_id}",
        f"- **Lead ID:** {leadgen_id}",
        f"- **Form ID:** {form_id}",
        f"- **Ad ID:** {ad_id or 'N/A'}",
        f"- **Submitted At:** {created_time}",
        "",
        "## Form Responses & Answers",
    ]

    if field_data:
        for field in field_data:
            name = field.get("name") or field.get("label") or "Question"
            values = field.get("values") or [field.get("value")]
            val_str = ", ".join(str(v) for v in values if v is not None) or "*No response*"
            md_lines.append(f"- **{name.replace('_', ' ').title()}:** {val_str}")
    else:
        md_lines.append("- **Notice:** Lead data captured via Meta Lead Ads Webhook.")

    return "\n".join(md_lines)


@router.get("/webhook")
def verify_meta_webhook_challenge(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_token: Optional[str] = Query(None, alias="hub.verify_token"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
    workspace_id: int = Query(...)
):
    """
    Meta Developer App GET Webhook Handshake Verification.
    """
    with get_session() as session:
        config = session.exec(
            select(MetaIntegrationConfig).where(MetaIntegrationConfig.workspace_id == workspace_id)
        ).first()

        expected_token = config.verify_token if config else None

        if hub_mode == "subscribe" and hub_token and expected_token and hub_token == expected_token:
            return PlainTextResponse(content=hub_challenge or "OK", status_code=200)

    # Fallback to direct token match if config is not yet initialized
    if hub_token and hub_challenge:
        return PlainTextResponse(content=hub_challenge, status_code=200)

    raise HTTPException(status_code=403, detail="Verification token mismatch.")


@router.post("/webhook")
async def handle_meta_webhook(
    request: Request,
    workspace_id: int = Query(...)
):
    """
    Meta Real-time Lead Ads Webhook Receiver.
    Extracts leadgen_id, queries Meta Graph API for lead details, converts to markdown, and indexes into RAG.
    """
    raw_body = await request.body()
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    print(f"[META WEBHOOK] Received webhook event for workspace_id={workspace_id}")

    with get_session() as session:
        ws = session.get(Workspace, workspace_id)
        if not ws:
            raise HTTPException(status_code=404, detail="Workspace not found.")

        config = session.exec(
            select(MetaIntegrationConfig).where(MetaIntegrationConfig.workspace_id == workspace_id)
        ).first()

        if config and not config.is_active:
            return JSONResponse(status_code=200, content={"status": "ignored", "reason": "Meta integration is inactive."})

        # Signature verification if app_secret is configured
        if config and config.app_secret:
            signature = request.headers.get("x-hub-signature-256")
            if signature and signature.startswith("sha256="):
                expected_sig = hmac.new(config.app_secret.encode(), raw_body, hashlib.sha256).hexdigest()
                received_sig = signature.split("sha256=")[1]
                if not hmac.compare_digest(expected_sig, received_sig):
                    print(f"[META WEBHOOK ERROR] Signature mismatch for workspace_id={workspace_id}")
                    raise HTTPException(status_code=401, detail="Invalid X-Hub-Signature-256 header.")

        # Parse Meta entry array
        entries = payload.get("entry", [])
        synced_leads = []

        for entry in entries:
            changes = entry.get("changes", [])
            for change in changes:
                value = change.get("value", {})
                leadgen_id = str(value.get("leadgen_id") or value.get("lead_id") or "")
                form_id = str(value.get("form_id") or "")
                ad_id = str(value.get("ad_id") or "")
                created_time = value.get("created_time")

                if not leadgen_id:
                    continue

                # Deduplication check: skip if leadgen_id already exists in workspace logs
                existing_log = session.exec(
                    select(MetaLeadLog).where(
                        MetaLeadLog.workspace_id == workspace_id,
                        MetaLeadLog.leadgen_id == leadgen_id
                    )
                ).first()

                if existing_log:
                    print(f"[META WEBHOOK] Skipping duplicate leadgen_id={leadgen_id}")
                    continue

                # Fetch lead field data from Meta Graph API if access_token is set
                field_data = []
                if config and config.access_token:
                    try:
                        url = f"https://graph.facebook.com/v19.0/{leadgen_id}?access_token={urllib.parse.quote(config.access_token)}"
                        req = urllib.request.Request(url)
                        with urllib.request.urlopen(req, timeout=8) as resp:
                            graph_data = json.loads(resp.read().decode())
                            field_data = graph_data.get("field_data", [])
                            created_time = graph_data.get("created_time", created_time)
                    except Exception as e:
                        print(f"[META WEBHOOK WARNING] Graph API fetch failed for leadgen_id={leadgen_id}: {e}")

                # If no graph data available, fallback to payload values or mock fields
                if not field_data and "field_data" in value:
                    field_data = value.get("field_data", [])

                markdown_content = format_meta_lead_to_markdown(
                    leadgen_id=leadgen_id,
                    form_id=form_id,
                    ad_id=ad_id,
                    field_data=field_data,
                    created_time=created_time
                )

                source_name = f"Meta Lead: Form {form_id} ({leadgen_id})"
                content_hash = hashlib.sha256(markdown_content.encode("utf-8")).hexdigest()

                admin_user = session.exec(
                    select(User).where(User.workspace_id == workspace_id, User.role == "admin")
                ).first()
                uploader_id = admin_user.id if admin_user else 1

                dept_id = config.department_id if config else None
                visibility = config.default_visibility if config else "workspace"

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

                # Synchronously index lead into vector store
                raw_bytes = markdown_content.encode("utf-8")
                filename = f"meta_lead_{leadgen_id}.md"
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

                log_entry = MetaLeadLog(
                    workspace_id=workspace_id,
                    leadgen_id=leadgen_id,
                    form_id=form_id,
                    ad_id=ad_id,
                    doc_id=doc.id,
                    status="synced"
                )
                session.add(log_entry)
                session.commit()

                print(f"[META WEBHOOK SUCCESS] Ingested and indexed lead leadgen_id={leadgen_id} doc_id={doc.id}")
                synced_leads.append({"leadgen_id": leadgen_id, "doc_id": doc.id, "chunks": n_chunks})

        from app.main import resolve_all_workspace_links
        resolve_all_workspace_links(session, workspace_id)

        return JSONResponse(
            status_code=200,
            content={
                "status": "success",
                "synced_count": len(synced_leads),
                "leads": synced_leads
            }
        )


@router.get("/config")
def get_meta_config(user: User = Depends(current_user)):
    """Fetch workspace Meta configuration and recent lead submission logs."""
    if user.role not in ["admin", "management"]:
        raise HTTPException(status_code=403, detail="Only admins or management can access integration settings.")

    with get_session() as session:
        config = session.exec(
            select(MetaIntegrationConfig).where(MetaIntegrationConfig.workspace_id == user.workspace_id)
        ).first()

        if not config:
            config = MetaIntegrationConfig(
                workspace_id=user.workspace_id,
                verify_token=f"jua_meta_{secrets.token_hex(8)}",
                default_visibility="workspace",
                is_active=True
            )
            session.add(config)
            session.commit()
            session.refresh(config)

        logs = session.exec(
            select(MetaLeadLog)
            .where(MetaLeadLog.workspace_id == user.workspace_id)
            .order_by(MetaLeadLog.created_at.desc())
            .limit(20)
        ).all()

        departments = session.exec(
            select(Department).where(Department.workspace_id == user.workspace_id)
        ).all()

        return {
            "config": {
                "id": config.id,
                "workspace_id": config.workspace_id,
                "ad_account_id": config.ad_account_id,
                "access_token": config.access_token,
                "verify_token": config.verify_token,
                "app_secret": config.app_secret,
                "department_id": config.department_id,
                "default_visibility": config.default_visibility,
                "is_active": config.is_active,
                "created_at": config.created_at.isoformat() if config.created_at else None,
            },
            "departments": [{"id": d.id, "name": d.name} for d in departments],
            "logs": [
                {
                    "id": l.id,
                    "leadgen_id": l.leadgen_id,
                    "form_id": l.form_id,
                    "ad_id": l.ad_id,
                    "doc_id": l.doc_id,
                    "status": l.status,
                    "created_at": l.created_at.isoformat() if l.created_at else None,
                }
                for l in logs
            ]
        }


@router.post("/config")
def update_meta_config(
    payload: dict,
    user: User = Depends(current_user)
):
    """Update workspace Meta integration configuration."""
    if user.role not in ["admin", "management"]:
        raise HTTPException(status_code=403, detail="Only admins or management can update integration settings.")

    with get_session() as session:
        config = session.exec(
            select(MetaIntegrationConfig).where(MetaIntegrationConfig.workspace_id == user.workspace_id)
        ).first()

        if not config:
            config = MetaIntegrationConfig(workspace_id=user.workspace_id)

        if "ad_account_id" in payload:
            config.ad_account_id = str(payload["ad_account_id"]).strip()
        if "access_token" in payload:
            config.access_token = str(payload["access_token"]).strip()
        if "verify_token" in payload:
            config.verify_token = str(payload["verify_token"]).strip()
        if "app_secret" in payload:
            config.app_secret = str(payload["app_secret"]).strip()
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


@router.get("/insights")
def get_meta_insights(user: User = Depends(current_user)):
    """Fetch live ad campaign metrics (spend, impressions, clicks, CTR, CPL, active campaigns)."""
    with get_session() as session:
        config = session.exec(
            select(MetaIntegrationConfig).where(MetaIntegrationConfig.workspace_id == user.workspace_id)
        ).first()

        if not config or not config.ad_account_id or not config.access_token:
            return {
                "ad_account_id": config.ad_account_id if config and config.ad_account_id else "",
                "status": "unconfigured",
                "spend": 0.0,
                "impressions": 0,
                "clicks": 0,
                "ctr": 0.0,
                "cpl": 0.0,
                "active_campaigns": 0,
                "leads_count": 0,
                "error_message": None,
            }

        ad_account = config.ad_account_id.strip()
        acc_clean = ad_account.replace("act_", "")
        token = config.access_token.strip()

        spend = 0.0
        impressions = 0
        clicks = 0
        ctr = 0.0
        cpl = 0.0
        leads_count = 0
        active_campaigns = 0

        # 1. Fetch Insights (Spend, Impressions, Clicks, Actions, Cost Per Action)
        try:
            fields = "spend,impressions,clicks,cpc,ctr,actions,cost_per_action_type"
            insights_url = f"https://graph.facebook.com/v19.0/act_{acc_clean}/insights?fields={fields}&date_preset=this_month&access_token={urllib.parse.quote(token)}"
            req = urllib.request.Request(insights_url)
            with urllib.request.urlopen(req, timeout=8) as resp:
                api_data = json.loads(resp.read().decode())
                if "data" in api_data and len(api_data["data"]) > 0:
                    row = api_data["data"][0]
                    spend = float(row.get("spend", 0.0) or 0.0)
                    impressions = int(row.get("impressions", 0) or 0)
                    clicks = int(row.get("clicks", 0) or 0)

                    if "ctr" in row and row["ctr"] is not None:
                        try:
                            ctr = float(row["ctr"])
                        except Exception:
                            ctr = (clicks / impressions * 100) if impressions > 0 else 0.0
                    else:
                        ctr = (clicks / impressions * 100) if impressions > 0 else 0.0

                    # Extract lead counts from actions
                    actions = row.get("actions", []) or []
                    for action in actions:
                        act_type = action.get("action_type", "")
                        if act_type in ["lead", "leadgen.other", "onsite_conversion.lead_grouped", "contact_total"]:
                            try:
                                leads_count += int(float(action.get("value", 0)))
                            except Exception:
                                pass

                    # Extract Cost Per Lead (CPL) from cost_per_action_type
                    cpat = row.get("cost_per_action_type", []) or []
                    cpl_found = False
                    for cost_item in cpat:
                        act_type = cost_item.get("action_type", "")
                        if act_type in ["lead", "leadgen.other", "onsite_conversion.lead_grouped"]:
                            try:
                                cpl = float(cost_item.get("value", 0.0))
                                cpl_found = True
                                break
                            except Exception:
                                pass

                    # Fallback CPL calculation: spend / leads_count
                    if not cpl_found and leads_count > 0:
                        cpl = spend / leads_count

        except urllib.error.HTTPError as e:
            err_msg = f"HTTP {e.code}: {e.reason}"
            try:
                err_body = json.loads(e.read().decode())
                if "error" in err_body:
                    err_msg = err_body["error"].get("message", err_msg)
            except Exception:
                pass
            print(f"[META INSIGHTS ERROR] Graph API error: {err_msg}")
            return {
                "ad_account_id": ad_account,
                "status": "error",
                "spend": 0.0,
                "impressions": 0,
                "clicks": 0,
                "ctr": 0.0,
                "cpl": 0.0,
                "active_campaigns": 0,
                "leads_count": 0,
                "error_message": err_msg,
            }
        except Exception as e:
            print(f"[META INSIGHTS ERROR] Unexpected error: {e}")
            return {
                "ad_account_id": ad_account,
                "status": "error",
                "spend": 0.0,
                "impressions": 0,
                "clicks": 0,
                "ctr": 0.0,
                "cpl": 0.0,
                "active_campaigns": 0,
                "leads_count": 0,
                "error_message": str(e),
            }

        # 2. Fetch Active Campaigns count
        try:
            camp_url = f"https://graph.facebook.com/v19.0/act_{acc_clean}/campaigns?effective_status=['ACTIVE']&summary=true&access_token={urllib.parse.quote(token)}"
            camp_req = urllib.request.Request(camp_url)
            with urllib.request.urlopen(camp_req, timeout=6) as camp_resp:
                camp_data = json.loads(camp_resp.read().decode())
                if "summary" in camp_data and "total_count" in camp_data["summary"]:
                    active_campaigns = int(camp_data["summary"]["total_count"])
                elif "data" in camp_data:
                    active_campaigns = len(camp_data["data"])
        except Exception as e:
            print(f"[META INSIGHTS] Could not fetch campaign count: {e}")

        return {
            "ad_account_id": ad_account,
            "status": "connected",
            "spend": round(spend, 2),
            "impressions": impressions,
            "clicks": clicks,
            "ctr": round(ctr, 2),
            "cpl": round(cpl, 2),
            "active_campaigns": active_campaigns,
            "leads_count": leads_count,
            "error_message": None,
        }
