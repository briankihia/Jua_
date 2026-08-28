from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class QueryRequest(BaseModel):
    question: str
    is_private: bool = False
    thread_id: Optional[str] = None
    scope: Optional[str] = "workspace"


class Source(BaseModel):
    n: int
    source: str
    loc: str = ""
    snippet: str
    similarity: float = 0.0


class QueryResponse(BaseModel):
    answer: str
    sources: list[Source]
    credits_remaining: int
    thread_id: Optional[str] = None


class TopUpRequest(BaseModel):
    tx_hash: str


class TopUpResponse(BaseModel):
    credits_added: int
    credits_remaining: int
    amount_usdc: float


class VisibilityUpdate(BaseModel):
    visibility: str


class SignupRequest(BaseModel):
    name: str
    email: str
    password: str
    workspace_id: int
    department_id: Optional[int] = None


class LoginRequest(BaseModel):
    email: str
    password: str


class AuthResponse(BaseModel):
    token: str
    user: dict
    workspace: dict
    credits_remaining: int


class DocumentCreate(BaseModel):
    source: str
    content: str
    visibility: str = "private"
    is_personal: bool = False
    participants: str = ""
    department_id: Optional[int] = None


class DocumentUpdate(BaseModel):
    content: str
    visibility: str = "private"
    is_personal: bool = False
    participants: str = ""
    department_id: Optional[int] = None


class SyncFile(BaseModel):
    path: str
    content: str


class SyncRequest(BaseModel):
    files: list[SyncFile]


class WorkspaceCreate(BaseModel):
    name: str
    allowed_domains: str = ""
    credit_balance: int = 20
    tier: str = "free"
    monthly_query_limit: Optional[int] = None
    max_users: Optional[int] = None
    billing_cycle_start: Optional[datetime] = None
    billing_cycle_end: Optional[datetime] = None


class WorkspaceCreditsUpdate(BaseModel):
    credits: int


class WorkspaceUpdate(BaseModel):
    name: str
    allowed_domains: str = ""
    tier: str = "free"
    monthly_query_limit: int
    max_users: int
    billing_cycle_start: datetime
    billing_cycle_end: datetime


class UserUpdate(BaseModel):
    name: str
    role: str
    status: str
    department_id: Optional[int] = None


class DepartmentCreate(BaseModel):
    name: str


class DepartmentResponse(BaseModel):
    id: int
    workspace_id: int
    name: str


class AgentApiKeyCreate(BaseModel):
    name: str
    scopes: str = "read"  # Comma-separated: "read", "write", "admin"


class AgentApiKeyResponse(BaseModel):
    id: int
    name: str
    scopes: str
    created_at: datetime
    raw_key: Optional[str] = None


class WebhookSubscriptionCreate(BaseModel):
    url: str
    event_type: str


class TierConfigResponse(BaseModel):
    id: int
    name: str
    display_name: str
    monthly_price_usdc: float
    monthly_query_limit: int
    max_users: int
    created_at: datetime


class TierConfigUpdate(BaseModel):
    display_name: str
    monthly_price_usdc: float
    monthly_query_limit: int
    max_users: int


class ByocModeUpdate(BaseModel):
    deployment_mode: str  # "managed" | "byoc_agent" | "privatelink"


class ByocTokenResponse(BaseModel):
    token: str
    workspace_id: int


class ByocStatusResponse(BaseModel):
    workspace_id: int
    deployment_mode: str
    agent_status: str
    agent_version: str
    last_heartbeat: Optional[datetime] = None
    total_local_docs: int = 0
    capabilities: dict = {}
    has_token: bool = False


