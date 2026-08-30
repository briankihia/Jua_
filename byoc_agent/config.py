import os
from pydantic import BaseModel


class AgentConfig(BaseModel):
    control_plane_url: str = os.getenv("KUZANA_CONTROL_PLANE_URL", "http://localhost:8000")
    tenant_token: str = os.getenv("KUZANA_TENANT_TOKEN", "")
    docs_dir: str = os.getenv("DOCS_DIR", "./private_docs")
    data_dir: str = os.getenv("DATA_DIR", "./data")
    llm_provider: str = os.getenv("LLM_PROVIDER", "mistral")  # mistral | anthropic | openai | ollama | mock
    anthropic_api_key: str = os.getenv("ANTHROPIC_API_KEY", "")
    openai_api_key: str = os.getenv("OPENAI_API_KEY", "")
    mistral_api_key: str = os.getenv("MISTRAL_API_KEY", "")
    llm_base_url: str = os.getenv("LLM_BASE_URL", "")
    llm_model: str = os.getenv("LLM_MODEL", "")
    heartbeat_interval_seconds: int = int(os.getenv("HEARTBEAT_INTERVAL_SECONDS", "15"))
    agent_version: str = "1.0.0"

    @property
    def effective_api_key(self) -> str:
        provider = self.llm_provider.lower()
        if provider == "mistral":
            return self.mistral_api_key or self.anthropic_api_key or self.openai_api_key
        if provider == "anthropic":
            return self.anthropic_api_key or self.mistral_api_key or self.openai_api_key
        if provider == "openai":
            return self.openai_api_key or self.mistral_api_key or self.anthropic_api_key
        return self.mistral_api_key or self.anthropic_api_key or self.openai_api_key

    @property
    def effective_model(self) -> str:
        if self.llm_model:
            return self.llm_model
        provider = self.llm_provider.lower()
        if provider == "mistral":
            return "mistral-small-latest"
        if provider == "openai":
            return "gpt-4o-mini"
        if provider == "anthropic":
            return "claude-3-5-sonnet-20241022"
        return "mistral-small-latest"


config = AgentConfig()
