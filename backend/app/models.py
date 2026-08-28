from __future__ import annotations
from datetime import datetime, timezone
from typing import Optional

from sqlmodel import Field, SQLModel, Column
from pgvector.sqlalchemy import Vector



def _now() -> datetime:
    return datetime.now(timezone.utc)


# Roles: admin | management | member
# Visibility: private | management | workspace | department
# Tier: free | pro | org


class Workspace(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    allowed_domains: str = ""  # Comma-separated list of approved domains, e.g. "jua.co, jua.io"
    is_active: bool = Field(default=True)
    tier: str = "free"
    credit_balance: int = 0
    monthly_query_limit: int = 20
    max_users: int = 5
    billing_cycle_start: datetime = Field(default_factory=_now)
    billing_cycle_end: datetime = Field(default_factory=_now)
    created_at: datetime = Field(default_factory=_now)


class Department(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    name: str


class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    name: str
    email: str = Field(default="", index=True, unique=True)
    password_hash: str = ""
    role: str = "member"
    wallet_address: str = ""
    status: str = "active"  # "active" or "pending_approval"
    department_id: Optional[int] = Field(default=None, foreign_key="department.id", index=True)
    created_at: datetime = Field(default_factory=_now)



class Document(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    uploader_id: int = Field(foreign_key="user.id")
    source: str  # filename / title
    visibility: str = "private"
    is_personal: bool = False  # informal conversation -> PII masking
    participants: str = ""  # comma-separated names for "go talk to X"
    n_chunks: int = 0
    content: str = ""  # Raw document text for editing / syncing
    content_hash: str = Field(default="", index=True)
    department_id: Optional[int] = Field(default=None, foreign_key="department.id", index=True)
    created_at: datetime = Field(default_factory=_now)


class Transaction(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    user_id: int = Field(foreign_key="user.id")
    tx_hash: str = Field(unique=True, index=True)  # replay guard
    amount_usdc: float = 0.0
    credits_added: int = 0
    created_at: datetime = Field(default_factory=_now)


class Usage(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    user_id: int = Field(foreign_key="user.id")
    question: str
    credits_spent: int = 1
    # LLM call observability
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    latency_ms: int = 0
    created_at: datetime = Field(default_factory=_now)


class ChatMessage(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    role: str  # "user" | "assistant"
    content: str
    sources: str = ""  # JSON string of cited sources
    is_private: bool = Field(default=False)
    thread_id: Optional[str] = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=_now)


class VectorStoreState(SQLModel, table=True):
    __tablename__ = "vector_store_state"
    id: Optional[int] = Field(default=None, primary_key=True)
    key: str = Field(default="global_vector_store", unique=True, index=True)
    vectors_blob: bytes
    meta_json: str
    updated_at: datetime = Field(default_factory=_now)


class DocumentLink(SQLModel, table=True):
    __tablename__ = "document_link"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    source_doc_id: int = Field(foreign_key="document.id", index=True)
    target_doc_id: int = Field(foreign_key="document.id", index=True)
    relation_type: str = Field(default="WIKI_LINK", index=True) # WIKI_LINK, SIMILAR_TO, ENTITY_COREF
    weight: float = Field(default=1.0) # Strength 0.0 - 1.0
    provenance: Optional[str] = Field(default=None) # Text snippet or metadata evidence



class AgentApiKey(SQLModel, table=True):
    __tablename__ = "agent_api_key"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    user_id: int = Field(foreign_key="user.id", index=True)  # The agent's designated user identity
    key_hash: str = Field(index=True, unique=True)
    name: str
    scopes: str = "read"  # Comma-separated list: "read", "write", "admin"
    is_active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=_now)


class WebhookSubscription(SQLModel, table=True):
    __tablename__ = "webhook_subscription"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    url: str
    event_type: str  # "credits.low" | "document.created" | "user.pending"
    is_active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=_now)


class TierConfig(SQLModel, table=True):
    __tablename__ = "tier_config"
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(unique=True, index=True)  # "free", "starter", "growth", "scale"
    display_name: str
    monthly_price_usdc: float
    monthly_query_limit: int
    max_users: int
    created_at: datetime = Field(default_factory=_now)


class DocumentChunk(SQLModel, table=True):
    __tablename__ = "document_chunk"
    id: Optional[int] = Field(default=None, primary_key=True)
    doc_id: int = Field(foreign_key="document.id", ondelete="CASCADE")
    workspace_id: int
    text: str
    parent_text: str = ""
    loc: str = ""
    embedding: list[float] = Field(sa_column=Column(Vector(256)))


class TallyIntegrationConfig(SQLModel, table=True):
    __tablename__ = "tally_integration_config"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True, unique=True)
    webhook_secret: str = ""
    department_id: Optional[int] = Field(default=None, foreign_key="department.id", index=True)
    default_visibility: str = "workspace"
    is_active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=_now)


class TallySubmissionLog(SQLModel, table=True):
    __tablename__ = "tally_submission_log"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    form_id: str = ""
    form_name: str = ""
    response_id: str = Field(index=True)
    doc_id: Optional[int] = Field(default=None, foreign_key="document.id")
    status: str = "synced"  # "synced" | "failed"
    created_at: datetime = Field(default_factory=_now)


class MetaIntegrationConfig(SQLModel, table=True):
    __tablename__ = "meta_integration_config"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True, unique=True)
    ad_account_id: str = ""
    access_token: str = ""
    verify_token: str = ""
    app_secret: str = ""
    department_id: Optional[int] = Field(default=None, foreign_key="department.id", index=True)
    default_visibility: str = "workspace"
    is_active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=_now)


class MetaLeadLog(SQLModel, table=True):
    __tablename__ = "meta_lead_log"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True)
    leadgen_id: str = Field(index=True)
    form_id: str = ""
    ad_id: str = ""
    doc_id: Optional[int] = Field(default=None, foreign_key="document.id")
    status: str = "synced"  # "synced" | "failed"
    created_at: datetime = Field(default_factory=_now)


class ClientDeployment(SQLModel, table=True):
    __tablename__ = "client_deployment"
    id: Optional[int] = Field(default=None, primary_key=True)
    workspace_id: int = Field(foreign_key="workspace.id", index=True, unique=True)
    deployment_mode: str = "managed"  # "managed" | "byoc_agent" | "privatelink"
    agent_token_hash: str = ""
    agent_status: str = "disconnected"  # "online" | "disconnected" | "error"
    agent_version: str = "1.0.0"
    total_local_docs: int = 0
    capabilities: str = "{}"  # JSON string
    last_heartbeat: Optional[datetime] = None
    created_at: datetime = Field(default_factory=_now)





