import json
import os
import numpy as np
from typing import Optional


from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse
from sqlmodel import select

from . import rag
from .tasks import process_ingestion_task
from .auth import (
    allowed_visibilities,
    create_token,
    current_user,
    hash_password,
    verify_password,
    check_agent_scope,
)
from .config import settings
from .db import get_session, init_db
from .llm import answer as generate_answer
from .llm import answer_stream as generate_answer_stream
from .llm import LLMCallStats
from . import semantic_cache as scache
from .models import ChatMessage, Document, DocumentChunk, Transaction, Usage, User, Workspace, DocumentLink, VectorStoreState, AgentApiKey, WebhookSubscription, TierConfig, Department, TallySubmissionLog, MetaLeadLog, ClientDeployment
from .payments import verify_usdc_transfer
from .schemas import (
    AuthResponse,
    LoginRequest,
    QueryRequest,
    QueryResponse,
    SignupRequest,
    Source,
    TopUpRequest,
    TopUpResponse,
    VisibilityUpdate,
    DocumentCreate,
    DocumentUpdate,
    SyncRequest,
    WorkspaceCreate,
    WorkspaceCreditsUpdate,
    WorkspaceUpdate,
    UserUpdate,
    AgentApiKeyCreate,
    AgentApiKeyResponse,
    WebhookSubscriptionCreate,
    DepartmentCreate,
    DepartmentResponse,
    TierConfigResponse,
    TierConfigUpdate,
)

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])

app = FastAPI(title="Jua")
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^https?://.*",
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

import traceback
import logging

log = logging.getLogger(__name__)
from fastapi import Request


def sanitize_null_bytes(val):
    """Recursively strip NUL (0x00) characters from strings, dicts, and lists to prevent PostgreSQL insertion errors."""
    if isinstance(val, str):
        return val.replace("\x00", "")
    if isinstance(val, list):
        return [sanitize_null_bytes(item) for item in val]
    if isinstance(val, dict):
        return {sanitize_null_bytes(k): sanitize_null_bytes(v) for k, v in val.items()}
    return val


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response

@app.middleware("http")
async def log_requests(request: Request, call_next):
    origin = request.headers.get("origin", "N/A")
    auth_hdr = "Present" if "authorization" in request.headers else "Missing"
    print(f"[HTTP.REQ] {request.method} {request.url.path} | Origin: {origin} | Auth: {auth_hdr}")
    try:
        response = await call_next(request)
        print(f"[HTTP.RES] {request.method} {request.url.path} -> Status {response.status_code}")
        return response
    except Exception as exc:
        print(f"[HTTP.ERR] Exception on {request.method} {request.url.path}: {exc}")
        traceback.print_exc()
        raise exc

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    print(f"[GLOBAL_ERROR] Unhandled exception on {request.method} {request.url.path}: {exc}")
    traceback.print_exc()
    origin = request.headers.get("origin", "*")
    return JSONResponse(
        status_code=500,
        content={"detail": f"Internal Server Error: {str(exc)}"},
        headers={
            "Access-Control-Allow-Origin": origin if origin != "N/A" else "*",
            "Access-Control-Allow-Credentials": "true",
        }
    )

@app.get("/")
@app.get("/health")
def health_check():
    return {"status": "ok", "service": "jua-backend"}


from . import syncengine_sdk
from .config import settings
syncengine_sdk.init(app, token=settings.syncengine_monitor_token)

from .mcp_router import router as mcp_router
app.include_router(mcp_router, prefix="/mcp", tags=["mcp"])

from .tally_router import router as tally_router
app.include_router(tally_router)

from .meta_router import router as meta_router
app.include_router(meta_router)

from .byoc_router import router as byoc_router, tunnel_manager
app.include_router(byoc_router)



from datetime import datetime, timezone

def add_one_month(dt: datetime) -> datetime:
    month = dt.month
    year = dt.year
    day = dt.day
    
    next_month = month + 1
    next_year = year
    if next_month > 12:
        next_month = 1
        next_year += 1
        
    for d in range(day, 0, -1):
        try:
            return dt.replace(year=next_year, month=next_month, day=d)
        except ValueError:
            continue
    return dt


def check_and_rollover_billing_cycle(ws: Workspace, session) -> bool:
    now = datetime.now(timezone.utc)
    changed = False
    
    if ws.billing_cycle_start and ws.billing_cycle_start.tzinfo is None:
        ws.billing_cycle_start = ws.billing_cycle_start.replace(tzinfo=timezone.utc)
    if ws.billing_cycle_end and ws.billing_cycle_end.tzinfo is None:
        ws.billing_cycle_end = ws.billing_cycle_end.replace(tzinfo=timezone.utc)

    if not ws.billing_cycle_start:
        ws.billing_cycle_start = ws.created_at or now
        if ws.billing_cycle_start.tzinfo is None:
            ws.billing_cycle_start = ws.billing_cycle_start.replace(tzinfo=timezone.utc)
        changed = True
    if not ws.billing_cycle_end:
        ws.billing_cycle_end = add_one_month(ws.billing_cycle_start)
        changed = True
        
    while now > ws.billing_cycle_end:
        ws.billing_cycle_start = ws.billing_cycle_end
        ws.billing_cycle_end = add_one_month(ws.billing_cycle_start)
        changed = True
        
    if changed:
        session.add(ws)
        session.commit()
        session.refresh(ws)
        
    return changed


def get_queries_used_in_cycle(session, workspace_id: int, start: datetime, end: datetime) -> int:
    return len(session.exec(
        select(Usage)
        .where(Usage.workspace_id == workspace_id)
        .where(Usage.created_at >= start)
        .where(Usage.created_at < end)
    ).all())


def get_tier_defaults(session, tier: str) -> tuple[int, int]:
    cfg = session.exec(select(TierConfig).where(TierConfig.name == tier.lower())).first()
    if cfg:
        return cfg.monthly_query_limit, cfg.max_users
    # Fallback
    if tier.lower() == "starter":
        return 500, 5
    elif tier.lower() == "growth":
        return 2500, 20
    elif tier.lower() == "scale":
        return 10000, 75
    else:
        return 20, 5


import redis

_cache_client = None

def get_cache():
    global _cache_client
    if _cache_client is None:
        try:
            _cache_client = redis.Redis.from_url(settings.redis_url, socket_timeout=2.0)
        except Exception as e:
            print(f"[CACHE] Error connecting to Redis: {e}")
    return _cache_client

def invalidate_cache(user_id: int):
    r = get_cache()
    if r:
        try:
            r.delete(f"user:{user_id}:me")
            print(f"[CACHE] Invalidated /me cache for user_id={user_id}")
        except Exception as e:
            print(f"[CACHE] Error invalidating cache: {e}")


def _seed_tiers() -> None:
    with get_session() as s:
        existing = s.exec(select(TierConfig)).first()
        if existing:
            return
        defaults = [
            {"name": "free", "display_name": "Free Tier", "monthly_price_usdc": 0.0, "monthly_query_limit": 20, "max_users": 5},
            {"name": "starter", "display_name": "Team Starter", "monthly_price_usdc": 50.0, "monthly_query_limit": 500, "max_users": 5},
            {"name": "growth", "display_name": "Team Growth", "monthly_price_usdc": 200.0, "monthly_query_limit": 2500, "max_users": 20},
            {"name": "scale", "display_name": "Business Scale", "monthly_price_usdc": 800.0, "monthly_query_limit": 10000, "max_users": 75},
        ]
        for d in defaults:
            s.add(TierConfig(**d))
        s.commit()


@app.on_event("startup")
def _startup() -> None:
    from .logging_config import configure_logging
    configure_logging()
    init_db()
    _seed_tiers()
    
    # Sync demo users password to demo_password for seamless demo login
    try:
        from .auth import hash_password
        with get_session() as s:
            demo_users_list = s.exec(select(User).where(User.email.like("%@jua.co") | (User.email == "ceez@kuzana.co"))).all()
            for u in demo_users_list:
                u.password_hash = hash_password(settings.demo_password)
                s.add(u)
            s.commit()
            print(f"[STARTUP] Passwords for {len(demo_users_list)} demo user(s) synced to '{settings.demo_password}'")
    except Exception as e:
        print(f"[STARTUP] Error resetting demo passwords: {e}")
        
    _seed_documents()


def _seed_documents() -> None:
    """Index the bundled sample docs once, so the demo works out of the box."""
    import os
    import hashlib

    with get_session() as s:
        ws = s.exec(select(Workspace)).first()
        if not ws or s.exec(select(Document).where(Document.workspace_id == ws.id)).first():
            return
        admin = s.exec(select(User).where(User.role == "admin")).first()
        member = s.exec(select(User).where(User.role == "member")).first()
        root = os.path.join(os.path.dirname(__file__), "..", "..", "sample_docs")
        seeds = [
            ("onboarding_faq.md", "workspace", False, "", admin),
            ("whatsapp_export.txt", "workspace", True, "Kyle, Felicity", member),
        ]
        for fname, vis, personal, parts, uploader in seeds:
            path = os.path.join(root, fname)
            if not os.path.exists(path) or not uploader:
                continue
            raw = open(path, "rb").read()
            full_text = rag.get_full_text(fname, raw)
            
            # Check frontmatter if markdown/text
            fm = {}
            clean_text = full_text
            if fname.lower().endswith((".md", ".markdown", ".txt")):
                fm, clean_text = rag.parse_frontmatter(full_text)
                
            doc_hash = hashlib.sha256(clean_text.encode("utf-8", errors="ignore")).hexdigest()
            
            doc = Document(
                workspace_id=ws.id, uploader_id=uploader.id, source=fname,
                visibility=vis, is_personal=personal, participants=parts,
                content=full_text, content_hash=doc_hash,
            )
            s.add(doc)
            s.commit()
            s.refresh(doc)
            doc.n_chunks = rag.index_document(
                doc_id=doc.id, workspace_id=ws.id, uploader_id=uploader.id, source=fname,
                visibility=vis, is_personal=personal, raw=raw, filename=fname,
            )
            s.add(doc)
            s.commit()


def dispatch_webhook_event(workspace_id: int, event_type: str, payload: dict) -> None:
    """Dispatches a webhook event to all active subscribers of the workspace in a background thread."""
    import urllib.request
    import json
    import threading
    import time
    from datetime import datetime, timezone
    
    def background_dispatch():
        # Sleep slightly to allow the caller's DB transaction to commit
        time.sleep(0.1)
        try:
            with get_session() as s:
                subs = s.exec(
                    select(WebhookSubscription).where(
                        WebhookSubscription.workspace_id == workspace_id,
                        WebhookSubscription.event_type == event_type,
                        WebhookSubscription.is_active == True
                    )
                ).all()
                
                if not subs:
                    return
                    
                for sub in subs:
                    event_data = {
                        "subscription_id": sub.id,
                        "event_type": event_type,
                        "workspace_id": workspace_id,
                        "payload": payload,
                        "timestamp": datetime.now(timezone.utc).isoformat()
                    }
                    try:
                        req = urllib.request.Request(
                            sub.url,
                            data=json.dumps(event_data).encode("utf-8"),
                            headers={"Content-Type": "application/json"},
                            method="POST"
                        )
                        with urllib.request.urlopen(req, timeout=5.0) as response:
                            print(f"[WEBHOOK] Event '{event_type}' dispatched to {sub.url} - Status: {response.getcode()}")
                    except Exception as e:
                        print(f"[WEBHOOK] Error dispatching event '{event_type}' to {sub.url}: {e}")
        except Exception as db_err:
            print(f"[WEBHOOK] DB error in background dispatcher: {db_err}")

    threading.Thread(target=background_dispatch, daemon=True).start()



# ------------------------------------------------------------------- auth ---
def _auth_payload(s, user: User) -> AuthResponse:
    ws = s.get(Workspace, user.workspace_id)
    check_and_rollover_billing_cycle(ws, s)
    used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
    remaining = max(0, ws.monthly_query_limit - used)
    return AuthResponse(
        token=create_token(user.id),
        user={"id": user.id, "name": user.name, "role": user.role, "email": user.email, "department_id": user.department_id},
        workspace={"id": ws.id, "name": ws.name, "tier": ws.tier},
        credits_remaining=remaining,
    )


@app.get("/auth/companies")
def get_companies():
    """Retrieve list of active workspaces for signup dropdown."""
    with get_session() as s:
        ws = s.exec(select(Workspace).where(Workspace.is_active == True)).all()
        return [{"id": w.id, "name": w.name} for w in ws]


@app.post("/auth/signup")
@limiter.limit("5/minute")
def signup(request: Request, req: SignupRequest):
    with get_session() as s:
        if s.exec(select(User).where(User.email == req.email.lower())).first():
            raise HTTPException(409, "An account with that email already exists.")
        
        ws = s.get(Workspace, req.workspace_id)
        if not ws or not ws.is_active:
            raise HTTPException(404, "Selected company is invalid or inactive.")

        # Domain verification
        email_domain = req.email.split("@")[-1].lower().strip()
        allowed = [d.strip().lower() for d in ws.allowed_domains.split(",") if d.strip()]
        if allowed and email_domain not in allowed:
            raise HTTPException(403, f"Your email domain (@{email_domain}) is not authorized for {ws.name}.")

        # Seat limit verification
        existing_users_count = len(s.exec(select(User).where(User.workspace_id == ws.id)).all())
        if existing_users_count >= ws.max_users:
            raise HTTPException(
                403,
                f"Cannot sign up: Your organization '{ws.name}' has reached its user seat limit ({ws.max_users}). "
                "Contact your administrator to upgrade your plan."
            )

        # First user is admin, subsequent users are pending_approval members
        has_users = existing_users_count > 0
        if not has_users:
            role = "admin"
            status = "active"
        else:
            role = "member"
            status = "pending_approval"

        user = User(
            workspace_id=ws.id,
            name=req.name,
            email=req.email.lower(),
            password_hash=hash_password(req.password),
            role=role,
            status=status,
            department_id=req.department_id,
        )
        s.add(user)
        s.commit()
        s.refresh(user)

        if status == "pending_approval":
            raise HTTPException(403, "SUCCESS_PENDING_APPROVAL: Registration successful! Your account is pending approval by your company's administrator.")

        return _auth_payload(s, user)


@app.post("/auth/login", response_model=AuthResponse)
@limiter.limit("5/minute")
def login(request: Request, req: LoginRequest):
    with get_session() as s:
        user = s.exec(select(User).where(User.email == req.email.lower())).first()
        if not user or not verify_password(req.password, user.password_hash):
            raise HTTPException(401, "Incorrect email or password.")
        if user.status == "pending_approval":
            raise HTTPException(403, "Your account is pending approval by your company's administrator.")
        if user.status == "suspended":
            raise HTTPException(403, "Your account has been suspended by your company's administrator.")
        return _auth_payload(s, user)


@app.get("/me")
def me(user: User = Depends(current_user)):
    cache_key = f"user:{user.id}:me"
    r = get_cache()
    if r:
        try:
            cached = r.get(cache_key)
            if cached:
                print(f"[CACHE] Serving /me from Redis cache for user_id={user.id}")
                return json.loads(cached.decode("utf-8"))
        except Exception as e:
            print(f"[CACHE] Error reading from cache: {e}")
            
    with get_session() as s:
        ws = s.get(Workspace, user.workspace_id)
        check_and_rollover_billing_cycle(ws, s)
        used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
        remaining = max(0, ws.monthly_query_limit - used)
        current_users_count = len(s.exec(select(User).where(User.workspace_id == ws.id)).all())
        payload = {
            "user": {
                "id": user.id,
                "name": user.name,
                "role": user.role,
                "email": user.email,
                "workspace_id": user.workspace_id,
                "department_id": user.department_id,
            },
            "workspace": {
                "id": ws.id, 
                "name": ws.name, 
                "tier": ws.tier,
                "monthly_query_limit": ws.monthly_query_limit,
                "monthly_queries_used": used,
                "max_users": ws.max_users,
                "current_users_count": current_users_count,
                "billing_cycle_start": ws.billing_cycle_start.isoformat() if ws.billing_cycle_start else None,
                "billing_cycle_end": ws.billing_cycle_end.isoformat() if ws.billing_cycle_end else None,
            },
            "credits_remaining": remaining,
        }
        
        if r:
            try:
                # Cache for 60 seconds (short duration because usage changes on queries)
                r.setex(cache_key, 60, json.dumps(payload))
            except Exception as e:
                print(f"[CACHE] Error writing to cache: {e}")
                
        return payload


@app.get("/demo/users")
def demo_users():
    """Seeded accounts for one-click login in the demo (all share the demo password)."""
    with get_session() as s:
        return {
            "password": settings.demo_password,
            "users": [
                {"name": u.name, "role": u.role, "email": u.email}
                for u in s.exec(select(User).where(User.email.like("%@jua.co"))).all()
            ],
        }


def resolve_all_workspace_links(session, workspace_id: int):
    print(f"[LINKS] Starting resolve_all_workspace_links for workspace_id={workspace_id}...")
    try:
        docs = session.exec(select(Document).where(Document.workspace_id == workspace_id)).all()
        existing_links = session.exec(select(DocumentLink).where(DocumentLink.workspace_id == workspace_id)).all()
        print(f"[LINKS] Found {len(docs)} documents and {len(existing_links)} existing links in DB for workspace_id={workspace_id}")
        
        for l in existing_links:
            session.delete(l)
        session.commit()
        print(f"[LINKS] Deleted {len(existing_links)} existing links.")
        
        added_count = 0
        added_pairs = set()

        # 1. Explicit Wiki Links
        for doc in docs:
            if not doc.content:
                continue
            targets = rag.extract_wiki_links(doc.content)
            for target in targets:
                tgt_doc = session.exec(
                    select(Document)
                    .where(Document.workspace_id == workspace_id)
                    .where((Document.source == target) | (Document.source == f"{target}.md") | (Document.source == f"{target}.txt"))
                ).first()
                if tgt_doc and tgt_doc.id != doc.id:
                    pair_key = tuple(sorted([doc.id, tgt_doc.id]))
                    if pair_key not in added_pairs:
                        added_pairs.add(pair_key)
                        session.add(DocumentLink(
                            workspace_id=workspace_id,
                            source_doc_id=doc.id,
                            target_doc_id=tgt_doc.id,
                            relation_type="WIKI_LINK",
                            weight=1.0,
                            provenance=f"Explicit link [[{target}]]"
                        ))
                        added_count += 1

        # 2. Automated Entity Coreference Links (Zero Cost CPU NLP)
        doc_entities = {}
        for doc in docs:
            if doc.content:
                doc_entities[doc.id] = set(rag.extract_key_entities(doc.content))

        valid_docs = [d for d in docs if d.id in doc_entities and doc_entities[d.id]]
        for i in range(len(valid_docs)):
            for j in range(i + 1, len(valid_docs)):
                d1 = valid_docs[i]
                d2 = valid_docs[j]
                pair_key = tuple(sorted([d1.id, d2.id]))
                if pair_key in added_pairs:
                    continue
                shared = doc_entities[d1.id].intersection(doc_entities[d2.id])
                significant_shared = [e for e in shared if len(e) >= 4]
                if len(significant_shared) >= 1:
                    added_pairs.add(pair_key)
                    entity_sample = ", ".join(significant_shared[:3])
                    session.add(DocumentLink(
                        workspace_id=workspace_id,
                        source_doc_id=d1.id,
                        target_doc_id=d2.id,
                        relation_type="ENTITY_COREF",
                        weight=0.85,
                        provenance=f"Shared entities: {entity_sample}"
                    ))
                    added_count += 1

        # 3. Automated Semantic Similarity Edges (Zero Cost Vector Math)
        doc_vectors = {}
        for doc in docs:
            chunks = session.exec(select(DocumentChunk).where(DocumentChunk.doc_id == doc.id)).all()
            if chunks:
                vecs = [np.array(c.embedding, dtype=np.float32) for c in chunks if c.embedding is not None and len(c.embedding) > 0]
                if vecs:

                    avg_vec = np.mean(vecs, axis=0)
                    norm = np.linalg.norm(avg_vec)
                    if norm > 0:
                        doc_vectors[doc.id] = avg_vec / norm

        vector_doc_ids = list(doc_vectors.keys())
        for i in range(len(vector_doc_ids)):
            for j in range(i + 1, len(vector_doc_ids)):
                id1 = vector_doc_ids[i]
                id2 = vector_doc_ids[j]
                pair_key = tuple(sorted([id1, id2]))
                if pair_key in added_pairs:
                    continue
                v1 = doc_vectors[id1]
                v2 = doc_vectors[id2]
                sim = float(np.dot(v1, v2))
                if sim >= 0.72:
                    added_pairs.add(pair_key)
                    session.add(DocumentLink(
                        workspace_id=workspace_id,
                        source_doc_id=id1,
                        target_doc_id=id2,
                        relation_type="SIMILAR_TO",
                        weight=round(sim, 2),
                        provenance=f"Semantic similarity: {round(sim * 100, 1)}%"
                    ))
                    added_count += 1

        session.commit()
        print(f"[LINKS] resolve_all_workspace_links completed. Total link edges added: {added_count}")
    except Exception as e:
        print(f"[LINKS] ERROR in resolve_all_workspace_links for workspace_id={workspace_id}: {e}")
        import traceback
        traceback.print_exc()
        raise e



# --------------------------------------------------------------- ingestion ---
@app.post("/ingest")
@limiter.limit("10/minute")
async def ingest(
    request: Request,
    file: UploadFile = File(...),
    visibility: str = Form("private"),
    is_personal: bool = Form(False),
    participants: str = Form(""),
    department_id: Optional[int] = Form(None),
    user: User = Depends(current_user),
):
    if visibility not in ("private", "management", "workspace", "department"):
        raise HTTPException(400, "Invalid visibility.")

    # Sanitize filename against directory traversal attacks
    safe_filename = os.path.basename(file.filename or "uploaded_document")

    # Safe chunked streaming read with 50 MB maximum size limit to protect RAM
    MAX_FILE_SIZE = 50 * 1024 * 1024  # 50 MB
    CHUNK_SIZE = 64 * 1024  # 64 KB
    
    total_size = 0
    chunks = []
    while True:
        chunk = await file.read(CHUNK_SIZE)
        if not chunk:
            break
        total_size += len(chunk)
        if total_size > MAX_FILE_SIZE:
            raise HTTPException(413, "File size exceeds the 50 MB maximum limit.")
        chunks.append(chunk)
    
    raw = b"".join(chunks)
    
    # Extract full text and check frontmatter if markdown/text
    full_text = rag.get_full_text(safe_filename, raw)
    fm = {}
    clean_text = full_text
    if safe_filename.lower().endswith((".md", ".markdown", ".txt")):
        fm, clean_text = rag.parse_frontmatter(full_text)
        if fm:
            raw = clean_text.encode("utf-8", errors="ignore")
            
    visibility = fm.get("visibility", visibility)
    is_personal = bool(fm.get("is_personal", is_personal))
    participants = str(fm.get("participants", participants))
    if "department_id" in fm:
        try:
            department_id = int(fm["department_id"])
        except ValueError:
            pass

    if visibility == "department":
        if department_id is None:
            if user.department_id is not None:
                department_id = user.department_id
            else:
                raise HTTPException(400, "User must belong to a department to upload with department visibility.")
        elif user.role not in ("admin", "management") and department_id != user.department_id:
            raise HTTPException(403, "Members can only upload documents to their own department.")
    
    segments = rag.extract_segments(safe_filename, raw)
    if not segments:
        raise HTTPException(400, "Could not extract any text from the file.")

    auto_personal, auto_parts = rag.detect_personal(
        safe_filename, "\n".join(seg["text"] for seg in segments)
    )
    if not is_personal and auto_personal:
        is_personal = True
        if not participants:
            participants = ", ".join(auto_parts)

    import hashlib
    doc_hash = hashlib.sha256(clean_text.encode("utf-8", errors="ignore")).hexdigest()

    with get_session() as s:
        doc = Document(
            workspace_id=user.workspace_id,
            uploader_id=user.id,
            source=sanitize_null_bytes(safe_filename),
            visibility=visibility,
            is_personal=is_personal,
            participants=sanitize_null_bytes(participants),
            content=sanitize_null_bytes(full_text),
            content_hash=doc_hash,
            department_id=department_id,
        )
        s.add(doc)
        s.commit()
        s.refresh(doc)

        process_ingestion_task.delay(
            doc.id,
            user.workspace_id,
            user.id,
            safe_filename,
            visibility,
            is_personal,
            raw.hex()
        )
        
        # Refresh document to load fields updated by task (e.g. n_chunks) if run synchronously
        s.refresh(doc)
        
        return JSONResponse(
            status_code=202,
            content={
                "document_id": doc.id,
                "status": "processing",
                "chunks": doc.n_chunks,
                "visibility": doc.visibility,
                "is_personal": doc.is_personal,
                "participants": participants,
                "department_id": doc.department_id,
            }
        )


# ------------------------------------------------------------------- query ---
@app.post("/query", response_model=QueryResponse)
@limiter.limit("30/minute")
async def query(request: Request, req: QueryRequest, user: User = Depends(current_user)):
    check_agent_scope(user, "read")
    thread_id = req.thread_id
    if not thread_id:
        import uuid
        thread_id = str(uuid.uuid4())

    with get_session() as s:
        ws = s.get(Workspace, user.workspace_id)
        check_and_rollover_billing_cycle(ws, s)
        used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
        if used >= ws.monthly_query_limit:
            raise HTTPException(
                402, f"Out of queries. Your monthly limit is {ws.monthly_query_limit} queries. Contact your administrator to upgrade."
            )

        deployment = s.exec(
            select(ClientDeployment).where(ClientDeployment.workspace_id == user.workspace_id)
        ).first()
        is_byoc = deployment is not None and deployment.deployment_mode == "byoc_agent"

        if is_byoc:
            if not tunnel_manager.is_online(user.workspace_id):
                raise HTTPException(
                    503,
                    "Your BYOC Private Cloud Runner is currently offline. Please start the agent container in your VPC or switch to Managed mode in Workspace Admin.",
                )

            collected = []
            sources = []
            stats = {}
            dept = s.get(Department, user.department_id) if user.department_id else None
            user_ctx = {
                "user_id": user.id,
                "name": user.name,
                "email": user.email,
                "role": user.role,
                "department_id": user.department_id,
                "department_name": dept.name if dept else None,
            }
            s.add(ChatMessage(workspace_id=ws.id, user_id=user.id, role="user", content=sanitize_null_bytes(req.question), is_private=req.is_private, thread_id=thread_id))

            async for event in tunnel_manager.dispatch_query_stream(
                workspace_id=ws.id,
                job_id=thread_id,
                query=req.question,
                user_context=user_ctx,
                scope=req.scope or "workspace",
            ):
                if event.get("type") == "token":
                    collected.append(event.get("text", ""))
                elif event.get("type") == "done":
                    sources = event.get("sources", [])
                    stats = event.get("stats", {})
                elif event.get("type") == "error":
                    raise HTTPException(502, f"BYOC Agent error: {event.get('message')}")

            full_answer = sanitize_null_bytes("".join(collected))
            clean_sources = sanitize_null_bytes(sources)
            s.add(
                ChatMessage(
                    workspace_id=ws.id,
                    user_id=user.id,
                    role="assistant",
                    content=full_answer,
                    sources=json.dumps(clean_sources),
                    is_private=req.is_private,
                    thread_id=thread_id,
                )
            )
            s.add(
                Usage(
                    workspace_id=ws.id,
                    user_id=user.id,
                    question=sanitize_null_bytes(req.question),
                    input_tokens=stats.get("input_tokens", 0),
                    output_tokens=stats.get("output_tokens", 0),
                    cost_usd=stats.get("cost_usd", 0.0),
                    latency_ms=round(stats.get("latency_ms", 0)),
                )
            )
            s.commit()
            invalidate_cache(user.id)
            used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
            remaining = max(0, ws.monthly_query_limit - used)

            formatted_sources = []
            for idx, sc in enumerate(sources):
                formatted_sources.append(
                    Source(
                        n=sc.get("n", idx + 1),
                        source=sc.get("source", "private_doc"),
                        loc=sc.get("loc", ""),
                        snippet=sc.get("snippet", "")[:200],
                        similarity=float(sc.get("similarity", 0.0)),
                    )
                )
            return QueryResponse(answer=full_answer, sources=formatted_sources, credits_remaining=remaining, thread_id=thread_id)

        non_private = [v for v in allowed_visibilities(user) if v != "private"]

        # --- Semantic cache check: serve repeat questions without hitting the LLM ---
        q_emb = rag.embed([req.question])[0]
        cached = scache.get_cached_answer(get_cache(), ws.id, req.question, q_emb)
        if cached:
            remaining = max(0, ws.monthly_query_limit - used)
            return QueryResponse(
                answer=cached["answer"],
                sources=cached.get("sources", []),
                credits_remaining=remaining,
                thread_id=thread_id,
            )

        # Retrieve at the lower PII floor so personal-conversation hits survive for the
        # "go talk to X" nudge; public answers are held to the stricter floor below.
        hits = rag.retrieve(
            req.question, user.workspace_id, user.id, non_private,
            user_department_id=user.department_id,
            search_scope=req.scope,
            k=5, min_similarity=settings.pii_min_similarity,
        )

        # PII masking: never surface content from personal conversations. Only nudge
        # "go talk to X" when a personal doc is genuinely among the most relevant hits
        # (top 2 by similarity), so it doesn't fire on every loosely-related question.
        public_hits = [
            h for h in hits
            if not h["meta"].get("is_personal") and (h.get("original_similarity", 0.0) >= settings.min_similarity or h.get("is_sparse", False))
        ]
        top_personal = [h for h in hits[:2] if h["meta"].get("is_personal")]

        # Guardrail: if nothing cleared the relevance floor, say so and DON'T charge —
        # a confident wrong answer is worse than no answer.
        if not public_hits and not top_personal:
            msg = (
                "I don't have anything about that in the knowledge base yet. "
                "Try rephrasing, or upload a document that covers it."
            )
            collaborators = _find_collaborators(s, ws.id, user.id, req.question)
            if collaborators:
                who = ", ".join(collaborators)
                msg += (
                    f"\n\n👥 {who} has/have also researched a similar topic. "
                    f"You might want to collaborate with them!"
                )
            s.add(ChatMessage(workspace_id=ws.id, user_id=user.id, role="user", content=sanitize_null_bytes(req.question), is_private=req.is_private, thread_id=thread_id))
            s.add(ChatMessage(workspace_id=ws.id, user_id=user.id, role="assistant", content=sanitize_null_bytes(msg), thread_id=thread_id))
            s.commit()
            remaining = max(0, ws.monthly_query_limit - used)
            return QueryResponse(answer=msg, sources=[], credits_remaining=remaining, thread_id=thread_id)

        answer_text, llm_stats = generate_answer(req.question, public_hits)

        if top_personal:
            people = _participants_for(s, [h["meta"]["doc_id"] for h in top_personal])
            if people:
                who = ", ".join(people)
                answer_text += (
                    f"\n\n💡 This also seems to have come up in a personal conversation "
                    f"involving {who}. The details are private, but you might want to talk to them."
                )

        collaborators = _find_collaborators(s, ws.id, user.id, req.question)
        if collaborators:
            who = ", ".join(collaborators)
            answer_text += (
                f"\n\n👥 {who} has/have also researched a similar topic. "
                f"You might want to collaborate with them!"
            )

        # Record usage (with token/cost stats from the LLM call) and check limits
        s.add(Usage(
            workspace_id=ws.id,
            user_id=user.id,
            question=sanitize_null_bytes(req.question),
            input_tokens=llm_stats.input_tokens,
            output_tokens=llm_stats.output_tokens,
            cost_usd=llm_stats.cost_usd,
            latency_ms=round(llm_stats.latency_ms),
        ))
        s.commit()
        invalidate_cache(user.id)
        
        used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
        remaining = max(0, ws.monthly_query_limit - used)
        if remaining < 10:
            dispatch_webhook_event(ws.id, "credits.low", {"credits_remaining": remaining, "workspace_name": ws.name})

        label_to_num = {}
        sources = []
        for h in public_hits:
            src_name = h["meta"].get("source", "unknown")
            loc = h["meta"].get("loc", "")
            lbl = f"{src_name} › {loc}" if loc else src_name
            if lbl not in label_to_num:
                num = len(label_to_num) + 1
                label_to_num[lbl] = num
                sources.append(
                    Source(
                        n=num,
                        source=sanitize_null_bytes(src_name),
                        loc=sanitize_null_bytes(loc),
                        snippet=sanitize_null_bytes(h["text"])[:200],
                        similarity=round(h.get("similarity", 0.0), 3),
                    )
                )
        clean_answer_text = sanitize_null_bytes(answer_text)
        clean_sources_json = json.dumps(sanitize_null_bytes([sc.model_dump() for sc in sources]))
        s.add(ChatMessage(workspace_id=ws.id, user_id=user.id, role="user", content=sanitize_null_bytes(req.question), is_private=req.is_private, thread_id=thread_id))
        s.add(
            ChatMessage(
                workspace_id=ws.id,
                user_id=user.id,
                role="assistant",
                content=clean_answer_text,
                sources=clean_sources_json,
                thread_id=thread_id,
            )
        )
        s.commit()
        # Store in semantic cache for future near-duplicate questions
        scache.set_cached_answer(
            get_cache(), ws.id, req.question, q_emb,
            answer=clean_answer_text,
            sources=[sc.model_dump() for sc in sources],
        )
        return QueryResponse(
            answer=answer_text, sources=sources, credits_remaining=remaining, thread_id=thread_id
        )


@app.post("/query/stream")
@limiter.limit("30/minute")
def query_stream(request: Request, req: QueryRequest, user: User = Depends(current_user)):
    print(f"[QUERY.STREAM] Received question='{req.question}' from user_id={user.id}, workspace_id={user.workspace_id}")
    check_agent_scope(user, "read")
    """Server-sent events: streams answer tokens, then a final event with sources."""
    thread_id = req.thread_id
    if not thread_id:
        import uuid
        thread_id = str(uuid.uuid4())

    def sse(payload: dict) -> str:
        return f"data: {json.dumps(payload)}\n\n"

    async def gen():
        print(f"[QUERY.STREAM.GEN] Starting SSE generation for thread_id={thread_id}")
        try:
            with get_session() as s:
                ws = s.get(Workspace, user.workspace_id)
                check_and_rollover_billing_cycle(ws, s)
                used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
                if used >= ws.monthly_query_limit:
                    print(f"[QUERY.STREAM.GEN] User {user.id} out of queries ({used}/{ws.monthly_query_limit})")
                    yield sse({"type": "error", "message": f"Out of queries. Your monthly limit is {ws.monthly_query_limit} queries. Contact your administrator to upgrade."})
                    return

                deployment = s.exec(
                    select(ClientDeployment).where(ClientDeployment.workspace_id == user.workspace_id)
                ).first()
                is_byoc = deployment is not None and deployment.deployment_mode == "byoc_agent"

                if is_byoc:
                    if not tunnel_manager.is_online(user.workspace_id):
                        yield sse({"type": "error", "message": "Your BYOC Private Cloud Runner is currently offline. Please start the agent container in your VPC or switch to Managed mode in Workspace Admin."})
                        return

                    collected = []
                    sources = []
                    stats = {}
                    dept = s.get(Department, user.department_id) if user.department_id else None
                    user_ctx = {
                        "user_id": user.id,
                        "name": user.name,
                        "email": user.email,
                        "role": user.role,
                        "department_id": user.department_id,
                        "department_name": dept.name if dept else None,
                    }
                    s.add(ChatMessage(workspace_id=ws.id, user_id=user.id, role="user", content=sanitize_null_bytes(req.question), is_private=req.is_private, thread_id=thread_id))
                    s.commit()

                    async for event in tunnel_manager.dispatch_query_stream(
                        workspace_id=ws.id,
                        job_id=thread_id,
                        query=req.question,
                        user_context=user_ctx,
                        scope=req.scope or "workspace",
                    ):
                        if event.get("type") == "token":
                            collected.append(event.get("text", ""))
                            yield sse({"type": "token", "text": event.get("text", "")})
                        elif event.get("type") == "done":
                            sources = event.get("sources", [])
                            stats = event.get("stats", {})
                        elif event.get("type") == "error":
                            yield sse({"type": "error", "message": event.get("message", "Error from BYOC Agent")})
                            return

                    full_answer = sanitize_null_bytes("".join(collected))
                    clean_sources = sanitize_null_bytes(sources)
                    s.add(
                        ChatMessage(
                            workspace_id=ws.id,
                            user_id=user.id,
                            role="assistant",
                            content=full_answer,
                            sources=json.dumps(clean_sources),
                            thread_id=thread_id,
                        )
                    )
                    s.add(
                        Usage(
                            workspace_id=ws.id,
                            user_id=user.id,
                            question=sanitize_null_bytes(req.question),
                            input_tokens=stats.get("input_tokens", 0),
                            output_tokens=stats.get("output_tokens", 0),
                            cost_usd=stats.get("cost_usd", 0.0),
                            latency_ms=round(stats.get("latency_ms", 0)),
                        )
                    )
                    s.commit()
                    invalidate_cache(user.id)

                    used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
                    remaining = max(0, ws.monthly_query_limit - used)
                    yield sse({
                        "type": "done",
                        "sources": clean_sources,
                        "credits_remaining": remaining,
                        "thread_id": thread_id,
                    })
                    return

                non_private = [v for v in allowed_visibilities(user) if v != "private"]
                print(f"[QUERY.STREAM.GEN] Executing RAG retrieval for question='{req.question}'...")
                hits = rag.retrieve(
                    req.question, user.workspace_id, user.id, non_private,
                    user_department_id=user.department_id,
                    search_scope=req.scope,
                    k=5, min_similarity=settings.pii_min_similarity,
                )
                print(f"[QUERY.STREAM.GEN] RAG retrieval completed. Hits count: {len(hits)}")
            public_hits = [
                h for h in hits
                if not h["meta"].get("is_personal") and (h.get("original_similarity", 0.0) >= settings.min_similarity or h.get("is_sparse", False))
            ]
            top_personal = [h for h in hits[:2] if h["meta"].get("is_personal")]

            s.add(ChatMessage(workspace_id=ws.id, user_id=user.id, role="user", content=sanitize_null_bytes(req.question), is_private=req.is_private, thread_id=thread_id))

            # Guardrail: nothing relevant -> don't charge.
            if not public_hits and not top_personal:
                msg = (
                    "I don't have anything about that in the knowledge base yet. "
                    "Try rephrasing, or upload a document that covers it."
                )
                collaborators = _find_collaborators(s, ws.id, user.id, req.question)
                if collaborators:
                    who = ", ".join(collaborators)
                    msg += (
                        f"\n\n👥 {who} has/have also researched a similar topic. "
                        f"You might want to collaborate with them!"
                    )
                yield sse({"type": "token", "text": msg})
                s.add(ChatMessage(workspace_id=ws.id, user_id=user.id, role="assistant", content=sanitize_null_bytes(msg), thread_id=thread_id))
                s.commit()
                remaining = max(0, ws.monthly_query_limit - used)
                yield sse({"type": "done", "sources": [], "credits_remaining": remaining, "thread_id": thread_id})
                return

            collected = []
            llm_stats = LLMCallStats()  # will be populated by the generator's final yield
            # Only call the LLM when there's public content to ground on. If the only
            # relevant hit is a personal conversation, we go straight to the masked nudge.
            if public_hits:
                try:
                    for chunk in generate_answer_stream(req.question, public_hits):
                        if isinstance(chunk, LLMCallStats):
                            llm_stats = chunk  # final stats object, not a text token
                        else:
                            collected.append(chunk)
                            yield sse({"type": "token", "text": chunk})
                except Exception as e:  # noqa: BLE001 - surface LLM errors, don't charge
                     detail = "the AI provider rejected the request"
                     if "insufficient_quota" in str(e) or "429" in str(e):
                         detail = "the AI provider is out of quota — add billing or use another key"
                     yield sse({"type": "error", "message": f"Couldn't generate an answer: {detail}."})
                     return

            if top_personal:
                people = _participants_for(s, [h["meta"]["doc_id"] for h in top_personal])
                if people:
                    lead = "\n\n" if collected else ""
                    note = (
                        f"{lead}💡 This came up in a private conversation involving "
                        f"{', '.join(people)}. I can't share those details, but you might want to "
                        f"talk to them."
                    )
                    collected.append(note)
                    yield sse({"type": "token", "text": note})

            collaborators = _find_collaborators(s, ws.id, user.id, req.question)
            if collaborators:
                who = ", ".join(collaborators)
                lead = "\n\n" if collected else ""
                note = (
                    f"{lead}👥 {who} has/have also researched a similar topic. "
                    f"You might want to collaborate with them!"
                )
                collected.append(note)
                yield sse({"type": "token", "text": note})

            s.add(Usage(
                workspace_id=ws.id,
                user_id=user.id,
                question=sanitize_null_bytes(req.question),
                input_tokens=llm_stats.input_tokens,
                output_tokens=llm_stats.output_tokens,
                cost_usd=llm_stats.cost_usd,
                latency_ms=round(llm_stats.latency_ms),
            ))
            s.commit()
            invalidate_cache(user.id)
            
            used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
            remaining = max(0, ws.monthly_query_limit - used)
            if remaining < 10:
                dispatch_webhook_event(ws.id, "credits.low", {"credits_remaining": remaining, "workspace_name": ws.name})

            label_to_num = {}
            sources = []
            for h in public_hits:
                src_name = h["meta"].get("source", "unknown")
                loc = h["meta"].get("loc", "")
                lbl = f"{src_name} › {loc}" if loc else src_name
                if lbl not in label_to_num:
                    num = len(label_to_num) + 1
                    label_to_num[lbl] = num
                    sources.append(
                        Source(
                            n=num,
                            source=sanitize_null_bytes(src_name),
                            loc=sanitize_null_bytes(loc),
                            snippet=sanitize_null_bytes(h["text"])[:200],
                            similarity=round(h.get("similarity", 0.0), 3),
                        )
                    )
            clean_stream_answer = sanitize_null_bytes("".join(collected))
            clean_stream_sources_json = json.dumps(sanitize_null_bytes([sc.model_dump() for sc in sources]))
            s.add(
                ChatMessage(
                    workspace_id=ws.id, user_id=user.id, role="assistant",
                    content=clean_stream_answer,
                    sources=clean_stream_sources_json,
                    thread_id=thread_id,
                )
            )
            s.commit()
            yield sse({
                "type": "done",
                "sources": [sc.model_dump() for sc in sources],
                "credits_remaining": remaining,
                "thread_id": thread_id,
            })
        except Exception as err:
            print(f"[QUERY.STREAM.GEN.ERROR] Exception during stream generation: {err}")
            import traceback
            traceback.print_exc()
            yield sse({"type": "error", "message": f"Server error: {str(err)}"})

    return StreamingResponse(gen(), media_type="text/event-stream")


def _participants_for(s, doc_ids: list[int]) -> list[str]:
    names: list[str] = []
    for doc_id in set(doc_ids):
        doc = s.get(Document, doc_id)
        if doc and doc.participants:
            names += [p.strip() for p in doc.participants.split(",") if p.strip()]
    return list(dict.fromkeys(names))


def _find_collaborators(s, workspace_id: int, current_user_id: int, question: str) -> list[str]:
    """Find names of other users in the workspace who have asked similar questions in public chats."""
    import numpy as np
    from sqlmodel import select
    from .models import ChatMessage, User

    # Query all user messages in the workspace from other users that were not private
    stmt = (
        select(ChatMessage.content, User.name)
        .join(User, ChatMessage.user_id == User.id)
        .where(ChatMessage.workspace_id == workspace_id)
        .where(ChatMessage.role == "user")
        .where(ChatMessage.is_private == False)
        .where(ChatMessage.user_id != current_user_id)
    )
    results = s.exec(stmt).all()
    if not results:
        return []

    # Group by user to collect their unique questions
    user_questions = {}
    for content, name in results:
        q_text = content.strip()
        if q_text:
            user_questions.setdefault(name, set()).add(q_text)

    # De-duplicate questions globally to minimize embedding calculations
    unique_questions = list(set(q for questions in user_questions.values() for q in questions))
    if not unique_questions:
        return []

    # Get embeddings for the unique questions and the current question
    try:
        q_embs = rag.embed(unique_questions)
        curr_emb = rag.embed([question])[0]
    except Exception:
        return []

    # Compute cosine similarities (dot product of normalized embeddings)
    similarities = np.dot(q_embs, curr_emb)

    # Find matching questions (similarity >= 0.60)
    matching_questions = {
        unique_questions[i] for i, sim in enumerate(similarities)
        if sim >= 0.60
    }
    if not matching_questions:
        return []

    # Find which users asked any of the matching questions
    collaborators = []
    for name, questions in user_questions.items():
        if questions & matching_questions:
            collaborators.append(name)

    return sorted(list(set(collaborators)))



@app.get("/history")
def history(thread_id: Optional[str] = None, user: User = Depends(current_user)):
    with get_session() as s:
        stmt = select(ChatMessage).where(ChatMessage.user_id == user.id)
        if thread_id:
            stmt = stmt.where(ChatMessage.thread_id == thread_id)
        else:
            stmt = stmt.where((ChatMessage.thread_id == None) | (ChatMessage.thread_id == ""))
        
        msgs = s.exec(stmt.order_by(ChatMessage.id)).all()
        return [
            {
                "role": m.role,
                "content": m.content,
                "sources": json.loads(m.sources) if m.sources else [],
            }
            for m in msgs
        ]


@app.get("/threads")
def get_threads(user: User = Depends(current_user)):
    print(f"[THREADS] Fetching threads for user_id={user.id}, email={user.email}")
    try:
        with get_session() as s:
            msgs = s.exec(
                select(ChatMessage)
                .where(ChatMessage.user_id == user.id)
                .order_by(ChatMessage.created_at.asc())
            ).all()
            
            threads_dict = {}
            for m in msgs:
                if not m.thread_id:
                    continue
                if m.thread_id not in threads_dict:
                    created_str = m.created_at.isoformat() if hasattr(m.created_at, "isoformat") else str(m.created_at or "")
                    threads_dict[m.thread_id] = {
                        "id": m.thread_id,
                        "title": m.content[:50] or "New Chat",
                        "created_at": created_str,
                    }
            
            sorted_threads = sorted(
                threads_dict.values(),
                key=lambda t: t["created_at"] or "",
                reverse=True
            )
            print(f"[THREADS] Returning {len(sorted_threads)} threads for user_id={user.id}")
            return sorted_threads
    except Exception as e:
        print(f"[THREADS.ERROR] Failed to fetch threads for user_id={user.id}: {e}")
        import traceback
        traceback.print_exc()
        raise e


# ----------------------------------------------------------------- payment ---
@app.post("/topup/verify", response_model=TopUpResponse)
def topup_verify(req: TopUpRequest, user: User = Depends(current_user)):
    with get_session() as s:
        if s.exec(select(Transaction).where(Transaction.tx_hash == req.tx_hash)).first():
            raise HTTPException(409, "This transaction was already used to add credits.")
        try:
            result = verify_usdc_transfer(req.tx_hash)
        except Exception as e:  # noqa: BLE001 - surface verification errors to client
            raise HTTPException(400, f"Could not verify transaction: {e}")

        # Determine which tier matches based on the USDC amount paid
        tiers = s.exec(select(TierConfig).order_by(TierConfig.monthly_price_usdc.desc())).all()
        matched_tier = None
        for t in tiers:
            if result["amount_usdc"] >= t.monthly_price_usdc and t.monthly_price_usdc > 0:
                matched_tier = t
                break

        # Fallback to cheapest paid tier if they paid something but less than Starter price
        if not matched_tier and tiers:
            cheapest = sorted([t for t in tiers if t.monthly_price_usdc > 0], key=lambda x: x.monthly_price_usdc)
            if cheapest:
                matched_tier = cheapest[0]

        ws = s.get(Workspace, user.workspace_id)
        if matched_tier:
            ws.tier = matched_tier.name
            ws.monthly_query_limit = matched_tier.monthly_query_limit
            ws.max_users = matched_tier.max_users
            
        now = datetime.now(timezone.utc)
        ws.billing_cycle_start = now
        ws.billing_cycle_end = add_one_month(now)
        s.add(ws)

        # Record transaction details
        credits_to_add = matched_tier.monthly_query_limit if matched_tier else int(result["amount_usdc"] * settings.credits_per_usdc)
        s.add(
            Transaction(
                workspace_id=ws.id,
                user_id=user.id,
                tx_hash=req.tx_hash,
                amount_usdc=result["amount_usdc"],
                credits_added=credits_to_add,
            )
        )
        s.commit()
        s.refresh(ws)

        used = get_queries_used_in_cycle(s, ws.id, ws.billing_cycle_start, ws.billing_cycle_end)
        remaining = max(0, ws.monthly_query_limit - used)

        return TopUpResponse(
            credits_added=credits_to_add,
            credits_remaining=remaining,
            amount_usdc=result["amount_usdc"],
        )


# ------------------------------------------------------- documents / governance ---
def _can_see_doc(user: User, d: Document) -> bool:
    """Same access rules as retrieval, applied to the document list itself."""
    if user.role == "admin":
        return True
    if d.visibility == "workspace":
        return True
    if d.visibility == "management":
        return user.role == "management"
    if d.visibility == "department":
        return user.role == "management" or (d.department_id == user.department_id and user.department_id is not None)
    return d.visibility == "private" and d.uploader_id == user.id


@app.get("/documents")
def list_documents(user: User = Depends(current_user)):
    print(f"[DOCS.LIST] Request by User ID {user.id} ({user.email}), Role: {user.role}, Workspace ID {user.workspace_id}")
    with get_session() as s:
        docs = s.exec(
            select(Document).where(Document.workspace_id == user.workspace_id)
        ).all()
        print(f"[DOCS.LIST] Found {len(docs)} total documents in DB for Workspace ID {user.workspace_id}")
        
        names = {u.id: u.name for u in s.exec(
            select(User).where(User.workspace_id == user.workspace_id)).all()}
            
        result = []
        for d in docs:
            visible = _can_see_doc(user, d)
            print(f"[DOCS.LIST] Document ID {d.id}: source='{d.source}', uploader_id={d.uploader_id}, visibility='{d.visibility}', can_see={visible}")
            if visible:
                result.append({
                    "id": d.id,
                    "source": d.source,
                    "visibility": d.visibility,
                    "is_personal": d.is_personal,
                    "uploader_id": d.uploader_id,
                    "uploader": names.get(d.uploader_id, "?"),
                    "mine": d.uploader_id == user.id,
                    "chunks": d.n_chunks,
                    "department_id": d.department_id,
                })
        print(f"[DOCS.LIST] Returning {len(result)} visible documents to client.")
        return result


@app.get("/departments", response_model=list[DepartmentResponse])
def list_departments(user: User = Depends(current_user)):
    with get_session() as s:
        depts = s.exec(
            select(Department).where(Department.workspace_id == user.workspace_id)
        ).all()
        return depts


@app.post("/departments", response_model=DepartmentResponse)
def create_department(body: DepartmentCreate, user: User = Depends(current_user)):
    if user.role not in ("admin", "management"):
        raise HTTPException(403, "Admin or Management role required.")
    with get_session() as s:
        existing = s.exec(
            select(Department).where(
                Department.workspace_id == user.workspace_id,
                Department.name == body.name
            )
        ).first()
        if existing:
            raise HTTPException(400, "Department already exists.")
            
        dept = Department(workspace_id=user.workspace_id, name=body.name)
        s.add(dept)
        s.commit()
        s.refresh(dept)
        return dept


def _require_admin(user: User) -> None:
    if user.role != "admin":
        raise HTTPException(403, "Admin only.")


@app.patch("/documents/{doc_id}")
def update_document(doc_id: int, body: VisibilityUpdate, user: User = Depends(current_user)):
    _require_admin(user)
    if body.visibility not in ("private", "management", "workspace", "department"):
        raise HTTPException(400, "Invalid visibility.")
    with get_session() as s:
        doc = s.get(Document, doc_id)
        if not doc or doc.workspace_id != user.workspace_id:
            raise HTTPException(404, "Document not found.")
        doc.visibility = body.visibility
        if body.visibility == "department" and doc.department_id is None:
            if user.department_id is not None:
                doc.department_id = user.department_id
            else:
                raise HTTPException(400, "User must have a department to update visibility to department.")
        s.add(doc)
        s.commit()
        rag.update_visibility(doc_id, body.visibility)
        return {"id": doc_id, "visibility": body.visibility}


@app.delete("/documents/{doc_id}")
def delete_document(doc_id: int, user: User = Depends(current_user)):
    _require_admin(user)
    with get_session() as s:
        doc = s.get(Document, doc_id)
        if not doc or doc.workspace_id != user.workspace_id:
            raise HTTPException(404, "Document not found.")
        
        # 1. Delete associated chunks
        chunks = s.exec(select(DocumentChunk).where(DocumentChunk.doc_id == doc_id)).all()
        for chunk in chunks:
            s.delete(chunk)

        # 2. Delete associated document links
        links = s.exec(
            select(DocumentLink).where(
                (DocumentLink.source_doc_id == doc_id) | (DocumentLink.target_doc_id == doc_id)
            )
        ).all()
        for link in links:
            s.delete(link)

        # 3. Unlink Tally submission logs
        tally_logs = s.exec(select(TallySubmissionLog).where(TallySubmissionLog.doc_id == doc_id)).all()
        for t in tally_logs:
            t.doc_id = None
            s.add(t)

        # 4. Unlink Meta lead logs
        meta_logs = s.exec(select(MetaLeadLog).where(MetaLeadLog.doc_id == doc_id)).all()
        for m in meta_logs:
            m.doc_id = None
            s.add(m)

        # 5. Delete document
        s.delete(doc)
        s.commit()
        return {"deleted": doc_id}


@app.get("/usage")
def usage(user: User = Depends(current_user)):
    _require_admin(user)
    with get_session() as s:
        rows = s.exec(
            select(Usage).where(Usage.workspace_id == user.workspace_id).order_by(Usage.id.desc())
        ).all()
        names = {u.id: u.name for u in s.exec(select(User).where(User.workspace_id == user.workspace_id)).all()}
        by_user: dict[str, int] = {}
        for r in rows:
            by_user[names.get(r.user_id, "?")] = by_user.get(names.get(r.user_id, "?"), 0) + r.credits_spent
        return {
            "total_queries": len(rows),
            "credits_used": sum(r.credits_spent for r in rows),
            "total_input_tokens": sum(r.input_tokens for r in rows),
            "total_output_tokens": sum(r.output_tokens for r in rows),
            "total_cost_usd": round(sum(r.cost_usd for r in rows), 4),
            "avg_latency_ms": round(sum(r.latency_ms for r in rows) / len(rows)) if rows else 0,
            "by_user": by_user,
            "recent": [
                {
                    "who": names.get(r.user_id, "?"),
                    "question": r.question,
                    "input_tokens": r.input_tokens,
                    "output_tokens": r.output_tokens,
                    "cost_usd": r.cost_usd,
                    "latency_ms": r.latency_ms,
                }
                for r in rows[:10]
            ],
        }


# ------------------------------------------------------------- admin governance ---
@app.get("/admin/pending-users")
def get_pending_users(user: User = Depends(current_user)):
    _require_admin(user)
    with get_session() as s:
        pending = s.exec(
            select(User)
            .where(User.workspace_id == user.workspace_id)
            .where(User.status == "pending_approval")
            .order_by(User.id.desc())
        ).all()
        return [
            {
                "id": u.id,
                "name": u.name,
                "email": u.email,
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in pending
        ]


@app.post("/admin/users/{target_user_id}/approve")
def approve_user(target_user_id: int, user: User = Depends(current_user)):
    _require_admin(user)
    with get_session() as s:
        target = s.get(User, target_user_id)
        if not target or target.workspace_id != user.workspace_id:
            raise HTTPException(404, "User not found in your workspace.")
        target.status = "active"
        s.add(target)
        s.commit()
        return {"status": "approved", "user_id": target_user_id}


@app.post("/admin/users/{target_user_id}/reject")
def reject_user(target_user_id: int, user: User = Depends(current_user)):
    _require_admin(user)
    with get_session() as s:
        target = s.get(User, target_user_id)
        if not target or target.workspace_id != user.workspace_id:
            raise HTTPException(404, "User not found in your workspace.")
        s.delete(target)
        s.commit()
        return {"status": "rejected", "user_id": target_user_id}


@app.get("/admin/users")
def get_workspace_users(user: User = Depends(current_user)):
    _require_admin(user)
    with get_session() as s:
        users = s.exec(
            select(User)
            .where(User.workspace_id == user.workspace_id)
            .order_by(User.id)
        ).all()
        return [
            {
                "id": u.id,
                "workspace_id": u.workspace_id,
                "name": u.name,
                "email": u.email,
                "role": u.role,
                "status": u.status,
                "wallet_address": u.wallet_address,
                "department_id": u.department_id,
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in users
        ]


@app.put("/admin/users/{target_user_id}")
def update_workspace_user(target_user_id: int, body: UserUpdate, user: User = Depends(current_user)):
    _require_admin(user)
    with get_session() as s:
        target = s.get(User, target_user_id)
        if not target or target.workspace_id != user.workspace_id:
            raise HTTPException(404, "User not found in your workspace.")
        
        # Lockout safety check
        if target.id == user.id:
            if body.status != "active":
                raise HTTPException(400, "Cannot suspend your own account.")
            if body.role != user.role:
                raise HTTPException(400, "Cannot demote or change your own role.")
                
        # Validate role
        if body.role not in ("admin", "management", "member"):
            raise HTTPException(400, f"Invalid role: {body.role}")
            
        # Validate status
        if body.status not in ("active", "suspended", "pending_approval"):
            raise HTTPException(400, f"Invalid status: {body.status}")
            
        if body.department_id is not None:
            dept = s.get(Department, body.department_id)
            if not dept or dept.workspace_id != user.workspace_id:
                raise HTTPException(400, "Invalid department ID.")

        target.name = body.name
        target.role = body.role
        target.status = body.status
        target.department_id = body.department_id
        s.add(target)
        s.commit()
        s.refresh(target)
        return {
            "id": target.id,
            "name": target.name,
            "role": target.role,
            "status": target.status,
            "department_id": target.department_id,
        }



@app.get("/documents/graph")
def get_document_graph(user: User = Depends(current_user)):
    with get_session() as s:
        docs = s.exec(
            select(Document).where(Document.workspace_id == user.workspace_id)
        ).all()
        visible_docs = [d for d in docs if _can_see_doc(user, d)]
        visible_doc_ids = {d.id for d in visible_docs}
        
        # Map department names
        depts = s.exec(
            select(Department).where(Department.workspace_id == user.workspace_id)
        ).all()
        dept_map = {dept.id: dept.name for dept in depts}
        
        nodes = [
            {
                "id": d.id,
                "label": d.source,
                "visibility": d.visibility,
                "department_id": d.department_id,
                "department_name": dept_map.get(d.department_id) if d.department_id else None
            }
            for d in visible_docs
        ]
        
        links = s.exec(
            select(DocumentLink).where(DocumentLink.workspace_id == user.workspace_id)
        ).all()
        
        edges = [
            {
                "source": l.source_doc_id,
                "target": l.target_doc_id,
                "relation_type": getattr(l, "relation_type", "WIKI_LINK") or "WIKI_LINK",
                "weight": getattr(l, "weight", 1.0) or 1.0,
                "provenance": getattr(l, "provenance", None)
            }
            for l in links
            if l.source_doc_id in visible_doc_ids and l.target_doc_id in visible_doc_ids
        ]
        
        return {"nodes": nodes, "links": edges}



@app.get("/documents/{doc_id}")
def get_document(doc_id: int, user: User = Depends(current_user)):
    with get_session() as s:
        doc = s.get(Document, doc_id)
        if not doc or doc.workspace_id != user.workspace_id:
            raise HTTPException(404, "Document not found.")
        if not _can_see_doc(user, doc):
            raise HTTPException(403, "Access denied.")
        return {
            "id": doc.id,
            "source": doc.source,
            "content": doc.content or "",
            "visibility": doc.visibility,
            "is_personal": doc.is_personal,
            "participants": doc.participants,
            "mine": doc.uploader_id == user.id,
            "department_id": doc.department_id,
        }


@app.post("/documents")
def create_document(body: DocumentCreate, user: User = Depends(current_user)):
    check_agent_scope(user, "write")
    if body.visibility not in ("private", "management", "workspace", "department"):
        raise HTTPException(400, "Invalid visibility.")
        
    with get_session() as s:
        fm, clean_content = rag.parse_frontmatter(body.content)
        
        visibility = fm.get("visibility", body.visibility)
        is_personal = bool(fm.get("is_personal", body.is_personal))
        participants = str(fm.get("participants", body.participants))
        
        department_id = body.department_id
        if "department_id" in fm:
            try:
                department_id = int(fm["department_id"])
            except ValueError:
                pass

        if visibility == "department":
            if department_id is None:
                if user.department_id is not None:
                    department_id = user.department_id
                else:
                    raise HTTPException(400, "User must belong to a department to upload with department visibility.")
            elif user.role not in ("admin", "management") and department_id != user.department_id:
                raise HTTPException(403, "Members can only upload documents to their own department.")

        doc = Document(
            workspace_id=user.workspace_id,
            uploader_id=user.id,
            source=body.source,
            visibility=visibility,
            is_personal=is_personal,
            participants=participants,
            content=body.content,
            department_id=department_id,
        )
        s.add(doc)
        s.commit()
        s.refresh(doc)
        
        n = rag.index_document(
            doc_id=doc.id,
            workspace_id=user.workspace_id,
            uploader_id=user.id,
            source=body.source,
            visibility=visibility,
            is_personal=is_personal,
            text=clean_content
        )
        doc.n_chunks = n
        s.add(doc)
        s.commit()
        
        resolve_all_workspace_links(s, user.workspace_id)
        
        dispatch_webhook_event(
            user.workspace_id,
            "document.created",
            {"document_id": doc.id, "source": doc.source, "visibility": doc.visibility, "n_chunks": doc.n_chunks}
        )
        
        return {"id": doc.id, "chunks": n}


@app.put("/documents/{doc_id}")
def edit_document(doc_id: int, body: DocumentUpdate, user: User = Depends(current_user)):
    with get_session() as s:
        doc = s.get(Document, doc_id)
        if not doc or doc.workspace_id != user.workspace_id:
            raise HTTPException(404, "Document not found.")
            
        if doc.uploader_id != user.id and user.role != "admin":
            raise HTTPException(403, "Access denied.")
            
        fm, clean_content = rag.parse_frontmatter(body.content)
        visibility = fm.get("visibility", body.visibility)
        is_personal = bool(fm.get("is_personal", body.is_personal))
        participants = str(fm.get("participants", body.participants))
        
        department_id = body.department_id
        if "department_id" in fm:
            try:
                department_id = int(fm["department_id"])
            except ValueError:
                pass

        if visibility == "department":
            if department_id is None:
                if user.department_id is not None:
                    department_id = user.department_id
                else:
                    raise HTTPException(400, "User must belong to a department to upload with department visibility.")
            elif user.role not in ("admin", "management") and department_id != user.department_id:
                raise HTTPException(403, "Members can only upload documents to their own department.")

        doc.content = body.content
        doc.visibility = visibility
        doc.is_personal = is_personal
        doc.participants = participants
        doc.department_id = department_id
        s.add(doc)
        s.commit()
        
        rag.delete_document(doc_id)
        n = rag.index_document(
            doc_id=doc.id,
            workspace_id=user.workspace_id,
            uploader_id=user.id,
            source=doc.source,
            visibility=visibility,
            is_personal=is_personal,
            text=clean_content
        )
        doc.n_chunks = n
        s.add(doc)
        s.commit()
        
        resolve_all_workspace_links(s, user.workspace_id)
        return {"id": doc_id, "chunks": n}


@app.post("/sync/vault")
def sync_vault(body: SyncRequest, user: User = Depends(current_user)):
    check_agent_scope(user, "write")
    print(f"[SYNC] Received sync request from User ID {user.id} ({user.email}), Workspace ID {user.workspace_id}")
    with get_session() as s:
        updated_docs = []
        print(f"[SYNC] Request payload contains {len(body.files)} files")
        for f in body.files:
            filename = os.path.basename(f.path)
            print(f"[SYNC] Processing file: {f.path} (filename resolved: {filename})")
            
            doc = s.exec(
                select(Document)
                .where(Document.workspace_id == user.workspace_id)
                .where(Document.source == filename)
            ).first()
            
            fm, clean_content = rag.parse_frontmatter(f.content)
            visibility = fm.get("visibility", "private")
            is_personal = bool(fm.get("is_personal", False))
            participants = str(fm.get("participants", ""))
            
            import hashlib
            current_hash = hashlib.sha256(clean_content.encode("utf-8", errors="ignore")).hexdigest()
            
            if doc:
                print(f"[SYNC] Found existing document in DB (ID: {doc.id}, source: {doc.source})")
                chunks_in_store = s.exec(
                    select(DocumentChunk).where(DocumentChunk.doc_id == doc.id)
                ).first() is not None
                
                if doc.content_hash != current_hash or not chunks_in_store:
                    if doc.content_hash != current_hash:
                        print(f"[SYNC] Document content changed. Updating Document ID {doc.id}...")
                    else:
                        print(f"[SYNC] Document chunks missing from database. Re-indexing Document ID {doc.id}...")
                    doc.content = f.content
                    doc.content_hash = current_hash
                    doc.visibility = visibility
                    doc.is_personal = is_personal
                    doc.participants = participants
                    s.add(doc)
                    s.commit()
                    
                    print(f"[SYNC] Re-indexing Document ID {doc.id}...")
                    rag.delete_document(doc.id)
                    n = rag.index_document(
                        doc_id=doc.id,
                        workspace_id=user.workspace_id,
                        uploader_id=user.id,
                        source=filename,
                        visibility=visibility,
                        is_personal=is_personal,
                        text=clean_content
                    )
                    doc.n_chunks = n
                    s.add(doc)
                    s.commit()
                    print(f"[SYNC] Document ID {doc.id} updated with {n} chunks.")
                    updated_docs.append(doc.id)
                    dispatch_webhook_event(
                        user.workspace_id,
                        "document.created",
                        {"document_id": doc.id, "source": doc.source, "visibility": doc.visibility, "n_chunks": doc.n_chunks}
                    )
                else:
                    print(f"[SYNC] Document content hash matches exactly and exists in database. Skipping update/re-indexing.")
            else:
                print(f"[SYNC] Document '{filename}' not found in DB. Creating new Document...")
                doc = Document(
                    workspace_id=user.workspace_id,
                    uploader_id=user.id,
                    source=filename,
                    visibility=visibility,
                    is_personal=is_personal,
                    participants=participants,
                    content=f.content,
                    content_hash=current_hash
                )
                s.add(doc)
                s.commit()
                s.refresh(doc)
                print(f"[SYNC] Created new Document ID {doc.id} in DB. Indexing in database...")
                
                n = rag.index_document(
                    doc_id=doc.id,
                    workspace_id=user.workspace_id,
                    uploader_id=user.id,
                    source=filename,
                    visibility=visibility,
                    is_personal=is_personal,
                    text=clean_content
                )
                doc.n_chunks = n
                s.add(doc)
                s.commit()
                print(f"[SYNC] Document ID {doc.id} indexed with {n} chunks.")
                updated_docs.append(doc.id)
                dispatch_webhook_event(
                    user.workspace_id,
                    "document.created",
                    {"document_id": doc.id, "source": doc.source, "visibility": doc.visibility, "n_chunks": doc.n_chunks}
                )
                
        if updated_docs:
            print(f"[SYNC] Resolving workspace links for Workspace ID {user.workspace_id}")
            resolve_all_workspace_links(s, user.workspace_id)
            
        print(f"[SYNC] Sync finished. Total synced: {len(body.files)}, Updated doc IDs: {updated_docs}")
        return {"synced_count": len(body.files), "updated_doc_ids": updated_docs}


# ------------------------------------------------------------- super admin ---
def _require_super_admin(user: User) -> None:
    if user.role != "super_admin":
        raise HTTPException(403, "Access denied. System administrators only.")


@app.get("/super-admin/workspaces")
def super_admin_get_workspaces(user: User = Depends(current_user)):
    _require_super_admin(user)
    with get_session() as s:
        workspaces = s.exec(select(Workspace)).all()
        result = []
        for w in workspaces:
            user_count = len(s.exec(select(User).where(User.workspace_id == w.id)).all())
            doc_count = len(s.exec(select(Document).where(Document.workspace_id == w.id)).all())
            result.append({
                "id": w.id,
                "name": w.name,
                "allowed_domains": w.allowed_domains,
                "is_active": w.is_active,
                "tier": w.tier,
                "credit_balance": w.credit_balance,
                "monthly_query_limit": w.monthly_query_limit,
                "max_users": w.max_users,
                "billing_cycle_start": w.billing_cycle_start.isoformat() if w.billing_cycle_start else None,
                "billing_cycle_end": w.billing_cycle_end.isoformat() if w.billing_cycle_end else None,
                "user_count": user_count,
                "doc_count": doc_count,
            })
        return result


@app.post("/super-admin/workspaces")
def super_admin_create_workspace(body: WorkspaceCreate, user: User = Depends(current_user)):
    _require_super_admin(user)
    with get_session() as s:
        if s.exec(select(Workspace).where(Workspace.name == body.name)).first():
            raise HTTPException(409, f"A workspace named '{body.name}' already exists.")
        
        # Load tier defaults if not custom specified
        ql, ml = get_tier_defaults(s, body.tier)
        monthly_query_limit = body.monthly_query_limit if body.monthly_query_limit is not None else ql
        max_users = body.max_users if body.max_users is not None else ml
        
        now = datetime.now(timezone.utc)
        billing_cycle_start = body.billing_cycle_start or now
        billing_cycle_end = body.billing_cycle_end or add_one_month(billing_cycle_start)
        
        ws = Workspace(
            name=body.name,
            allowed_domains=body.allowed_domains,
            credit_balance=body.credit_balance,
            tier=body.tier,
            monthly_query_limit=monthly_query_limit,
            max_users=max_users,
            billing_cycle_start=billing_cycle_start,
            billing_cycle_end=billing_cycle_end,
            is_active=True
        )
        s.add(ws)
        s.commit()
        s.refresh(ws)
        return ws


@app.post("/super-admin/workspaces/{workspace_id}/toggle-active")
def super_admin_toggle_workspace_active(workspace_id: int, user: User = Depends(current_user)):
    _require_super_admin(user)
    with get_session() as s:
        ws = s.get(Workspace, workspace_id)
        if not ws:
            raise HTTPException(404, "Workspace not found.")
        ws.is_active = not ws.is_active
        s.add(ws)
        s.commit()
        s.refresh(ws)
        return {"id": ws.id, "is_active": ws.is_active}


@app.post("/super-admin/workspaces/{workspace_id}/credits")
def super_admin_update_workspace_credits(workspace_id: int, body: WorkspaceCreditsUpdate, user: User = Depends(current_user)):
    _require_super_admin(user)
    with get_session() as s:
        ws = s.get(Workspace, workspace_id)
        if not ws:
            raise HTTPException(404, "Workspace not found.")
        ws.monthly_query_limit = body.credits
        s.add(ws)
        s.commit()
        s.refresh(ws)
        return {"id": ws.id, "credit_balance": ws.monthly_query_limit}


@app.put("/super-admin/workspaces/{workspace_id}")
def super_admin_update_workspace(workspace_id: int, body: WorkspaceUpdate, user: User = Depends(current_user)):
    _require_super_admin(user)
    with get_session() as s:
        ws = s.get(Workspace, workspace_id)
        if not ws:
            raise HTTPException(404, "Workspace not found.")
        ws.name = body.name
        ws.allowed_domains = body.allowed_domains
        ws.tier = body.tier
        ws.monthly_query_limit = body.monthly_query_limit
        ws.max_users = body.max_users
        ws.billing_cycle_start = body.billing_cycle_start
        ws.billing_cycle_end = body.billing_cycle_end
        s.add(ws)
        s.commit()
        s.refresh(ws)
        return ws


def _get_workspace_analytics_data(workspace_id: int) -> dict:
    from datetime import datetime, timedelta, timezone
    with get_session() as s:
        ws = s.get(Workspace, workspace_id)
        if not ws:
            raise HTTPException(404, "Workspace not found.")
        
        # 1. Core KPIs
        total_queries = len(s.exec(select(Usage).where(Usage.workspace_id == workspace_id)).all())
        total_users_count = len(s.exec(select(User).where(User.workspace_id == workspace_id)).all())
        active_user_ids = set(s.exec(select(Usage.user_id).where(Usage.workspace_id == workspace_id)).all())
        active_users_count = len(active_user_ids)
        doc_count = len(s.exec(select(Document).where(Document.workspace_id == workspace_id)).all())
        
        transactions = s.exec(select(Transaction).where(Transaction.workspace_id == workspace_id)).all()
        total_deposits_usdc = sum(t.amount_usdc for t in transactions)
        
        # 2. Queries over time (last 30 days)
        today = datetime.now(timezone.utc).date()
        date_map = {}
        for i in range(30):
            day = today - timedelta(days=i)
            date_map[day.strftime("%Y-%m-%d")] = 0
            
        usages = s.exec(select(Usage).where(Usage.workspace_id == workspace_id)).all()
        for u in usages:
            if isinstance(u.created_at, str):
                try:
                    dt = datetime.fromisoformat(u.created_at.replace("Z", "+00:00")).date()
                except Exception:
                    continue
            else:
                dt = u.created_at.date()
            dt_str = dt.strftime("%Y-%m-%d")
            if dt_str in date_map:
                date_map[dt_str] += 1
                
        queries_over_time = [{"date": k, "count": v} for k, v in sorted(date_map.items())]
        
        # 3. Recent Queries
        recent_usages = s.exec(select(Usage).where(Usage.workspace_id == workspace_id).order_by(Usage.created_at.desc()).limit(15)).all()
        top_queries = []
        for u in recent_usages:
            usr = s.get(User, u.user_id)
            top_queries.append({
                "id": u.id,
                "question": u.question,
                "user_name": usr.name if usr else "Unknown",
                "created_at": u.created_at.isoformat() if isinstance(u.created_at, datetime) else str(u.created_at)
            })
            
        # 4. Most referenced documents from ChatMessage.sources
        messages = s.exec(select(ChatMessage).where(ChatMessage.workspace_id == workspace_id).where(ChatMessage.role == "assistant")).all()
        doc_citations = {}
        for m in messages:
            if m.sources:
                try:
                    sources_data = json.loads(m.sources)
                    for src in sources_data:
                        src_name = src.get("source")
                        if src_name:
                            doc_citations[src_name] = doc_citations.get(src_name, 0) + 1
                except Exception:
                    pass
        top_documents = [{"source": k, "count": v} for k, v in sorted(doc_citations.items(), key=lambda x: x[1], reverse=True)[:10]]
        
        # 5. Usage by user
        user_queries_map = {}
        for u in usages:
            user_queries_map[u.user_id] = user_queries_map.get(u.user_id, 0) + 1
            
        users_in_ws = s.exec(select(User).where(User.workspace_id == workspace_id)).all()
        user_stats = [
            {
                "id": usr.id,
                "name": usr.name,
                "email": usr.email,
                "role": usr.role,
                "queries": user_queries_map.get(usr.id, 0)
            }
            for usr in users_in_ws
        ]
        user_stats.sort(key=lambda x: x["queries"], reverse=True)
        
        # 6. Combined Audit Log
        audit_events = []
        docs = s.exec(select(Document).where(Document.workspace_id == workspace_id)).all()
        for d in docs:
            usr = s.get(User, d.uploader_id)
            audit_events.append({
                "type": "document_upload",
                "detail": f"Document '{d.source}' indexed with {d.n_chunks} chunks (visibility: {d.visibility})",
                "user_name": usr.name if usr else "System",
                "created_at": d.created_at
            })
            
        for t in transactions:
            usr = s.get(User, t.user_id)
            audit_events.append({
                "type": "deposit",
                "detail": f"Deposited {t.amount_usdc} USDC for {t.credits_added} credits (hash: {t.tx_hash[:10]}...)",
                "user_name": usr.name if usr else "System",
                "created_at": t.created_at
            })
            
        for u in usages:
            usr = s.get(User, u.user_id)
            audit_events.append({
                "type": "query",
                "detail": f"Asked: '{u.question[:60]}...'",
                "user_name": usr.name if usr else "Unknown",
                "created_at": u.created_at
            })
            
        def _get_time(ev):
            t_val = ev["created_at"]
            if isinstance(t_val, str):
                try:
                    return datetime.fromisoformat(t_val.replace("Z", "+00:00"))
                except Exception:
                    return datetime.min.replace(tzinfo=timezone.utc)
            return t_val if t_val.tzinfo else t_val.replace(tzinfo=timezone.utc)
            
        audit_events.sort(key=_get_time, reverse=True)
        audit_events = audit_events[:25]
        
        for e in audit_events:
            if isinstance(e["created_at"], datetime):
                e["created_at"] = e["created_at"].isoformat()
                
        return {
            "workspace_id": workspace_id,
            "workspace_name": ws.name,
            "total_queries": total_queries,
            "active_users_count": active_users_count,
            "total_users_count": total_users_count,
            "doc_count": doc_count,
            "total_deposits_usdc": total_deposits_usdc,
            "queries_over_time": queries_over_time,
            "top_queries": top_queries,
            "top_documents": top_documents,
            "user_stats": user_stats,
            "audit_logs": audit_events
        }


@app.get("/super-admin/workspaces/{workspace_id}/analytics")
def super_admin_get_workspace_analytics(workspace_id: int, user: User = Depends(current_user)):
    _require_super_admin(user)
    return _get_workspace_analytics_data(workspace_id)


@app.get("/admin/workspace/analytics")
def get_own_workspace_analytics(user: User = Depends(current_user)):
    if user.role not in ("admin", "super_admin"):
        raise HTTPException(403, "Access denied. Workspace administrators only.")
    return _get_workspace_analytics_data(user.workspace_id)


# ------------------------------------------------------------- agent endpoints ---
@app.post("/agent/api-keys", response_model=AgentApiKeyResponse)
def create_api_key(body: AgentApiKeyCreate, user: User = Depends(current_user)):
    scopes_list = [sc.strip() for sc in body.scopes.split(",") if sc.strip()]
    if user.role not in ("admin", "management"):
        if "admin" in scopes_list:
            raise HTTPException(403, "Regular members cannot create agent API keys with 'admin' scope.")
    
    import secrets
    import hashlib
    raw_key = "kuzana_" + secrets.token_hex(20)
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    
    with get_session() as s:
        agent_key = AgentApiKey(
            workspace_id=user.workspace_id,
            user_id=user.id,
            key_hash=key_hash,
            name=body.name,
            scopes=body.scopes,
            is_active=True
        )
        s.add(agent_key)
        s.commit()
        s.refresh(agent_key)
        
        return AgentApiKeyResponse(
            id=agent_key.id,
            name=agent_key.name,
            scopes=agent_key.scopes,
            created_at=agent_key.created_at,
            raw_key=raw_key
        )


@app.get("/agent/api-keys", response_model=list[AgentApiKeyResponse])
def list_api_keys(user: User = Depends(current_user)):
    with get_session() as s:
        query = (
            select(AgentApiKey)
            .where(AgentApiKey.workspace_id == user.workspace_id)
            .where(AgentApiKey.is_active == True)
        )
        if user.role not in ("admin", "management"):
            query = query.where(AgentApiKey.user_id == user.id)
        
        keys = s.exec(query).all()
        return [
            AgentApiKeyResponse(
                id=k.id,
                name=k.name,
                scopes=k.scopes,
                created_at=k.created_at
            )
            for k in keys
        ]


@app.delete("/agent/api-keys/{key_id}")
def delete_api_key(key_id: int, user: User = Depends(current_user)):
    with get_session() as s:
        key = s.get(AgentApiKey, key_id)
        if not key or key.workspace_id != user.workspace_id:
            raise HTTPException(404, "API Key not found.")
        if user.role not in ("admin", "management") and key.user_id != user.id:
            raise HTTPException(403, "Access denied. You can only revoke your own API keys.")
        key.is_active = False
        s.add(key)
        s.commit()
        return {"detail": "API Key revoked successfully."}


@app.post("/agent/webhooks")
def create_webhook(body: WebhookSubscriptionCreate, user: User = Depends(current_user)):
    if user.role not in ("admin", "management"):
        raise HTTPException(403, "Access denied. Workspace administrators or management only.")
    if body.event_type not in ("credits.low", "document.created", "user.pending"):
        raise HTTPException(400, "Invalid event type.")
    with get_session() as s:
        sub = WebhookSubscription(
            workspace_id=user.workspace_id,
            url=body.url,
            event_type=body.event_type,
            is_active=True
        )
        s.add(sub)
        s.commit()
        s.refresh(sub)
        return {"id": sub.id, "url": sub.url, "event_type": sub.event_type, "created_at": sub.created_at}


@app.get("/agent/webhooks")
def list_webhooks(user: User = Depends(current_user)):
    if user.role not in ("admin", "management"):
        raise HTTPException(403, "Access denied. Workspace administrators or management only.")
    with get_session() as s:
        subs = s.exec(
            select(WebhookSubscription)
            .where(WebhookSubscription.workspace_id == user.workspace_id)
            .where(WebhookSubscription.is_active == True)
        ).all()
        return [{"id": sub.id, "url": sub.url, "event_type": sub.event_type, "created_at": sub.created_at} for sub in subs]


@app.delete("/agent/webhooks/{sub_id}")
def delete_webhook(sub_id: int, user: User = Depends(current_user)):
    if user.role not in ("admin", "management"):
        raise HTTPException(403, "Access denied. Workspace administrators or management only.")
    with get_session() as s:
        sub = s.get(WebhookSubscription, sub_id)
        if not sub or sub.workspace_id != user.workspace_id:
            raise HTTPException(404, "Subscription not found.")
        sub.is_active = False
        s.add(sub)
        s.commit()
        return {"detail": "Webhook subscription deleted successfully."}


@app.get("/admin/tiers", response_model=list[TierConfigResponse])
def get_tiers(user: User = Depends(current_user)):
    with get_session() as s:
        return s.exec(select(TierConfig)).all()


@app.put("/super-admin/tiers/{tier_name}", response_model=TierConfigResponse)
def update_tier(tier_name: str, body: TierConfigUpdate, user: User = Depends(current_user)):
    _require_super_admin(user)
    with get_session() as s:
        cfg = s.exec(select(TierConfig).where(TierConfig.name == tier_name.lower())).first()
        if not cfg:
            raise HTTPException(404, f"Tier '{tier_name}' not found.")
        cfg.display_name = body.display_name
        cfg.monthly_price_usdc = body.monthly_price_usdc
        cfg.monthly_query_limit = body.monthly_query_limit
        cfg.max_users = body.max_users
        s.add(cfg)
        s.commit()
        s.refresh(cfg)
        return cfg




