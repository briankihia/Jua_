import os
from pydantic import BaseModel


class AgentConfig(BaseModel):
    control_plane_url: str = os.getenv("KUZANA_CONTROL_PLANE_URL", "http://localhost:8000")
    tenant_token: str = os.getenv("KUZANA_TENANT_TOKEN", "")
    docs_dir: str = os.getenv("DOCS_DIR", "./private_docs")
    data_dir: str = os.getenv("DATA_DIR", "./data")
    llm_provider: str = os.getenv("LLM_PROVIDER", "anthropic")  # anthropic | openai | mock
    anthropic_api_key: str = os.getenv("ANTHROPIC_API_KEY", "")
    openai_api_key: str = os.getenv("OPENAI_API_KEY", "")
    llm_model: str = os.getenv("LLM_MODEL", "claude-3-5-sonnet-20241022")
    heartbeat_interval_seconds: int = int(os.getenv("HEARTBEAT_INTERVAL_SECONDS", "15"))
    agent_version: str = "1.0.0"


config = AgentConfig()
