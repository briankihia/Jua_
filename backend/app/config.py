from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # LLM provider is auto-detected by which key is set: Mistral > OpenAI > Anthropic.
    mistral_api_key: str = ""
    mistral_model: str = "mistral-small-latest"
    anthropic_api_key: str = ""
    answer_model: str = "claude-haiku-4-5-20251001"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    llamaparse_api_key: str = ""

    fuji_rpc_url: str = "https://api.avax-test.network/ext/bc/C/rpc"
    treasury_address: str = ""
    usdc_contract_address: str = ""
    credits_per_usdc: int = 100

    free_tier_credits: int = 20

    # Retrieval: drop hits below this cosine similarity, and if nothing clears the
    # bar, answer "not in the knowledge base" instead of guessing.
    min_similarity: float = 0.25
    # Lower bar for the "go talk to X" nudge — a moderately relevant personal
    # conversation is still worth pointing the user toward.
    pii_min_similarity: float = 0.18

    db_url: str = "sqlite:///jua.db"
    redis_url: str = "redis://localhost:6379"
    chroma_dir: str = "./chroma_store"

    # CORS configuration (comma-separated list of allowed origins)
    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000,https://kuzana-v4.vercel.app,https://kuzana-v5.vercel.app"

    @property
    def cors_origins_list(self) -> list[str]:
        if not self.cors_origins:
            return ["*"]
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    # Auth (change jwt_secret in production)
    jwt_secret: str = "dev-secret-change-me"
    sync_token: str = "kz_sync_dev_token"
    syncengine_monitor_token: str = "dare_prod_secret_2024"
    jwt_expire_hours: int = 168
    demo_password: str = "demo1234"


settings = Settings()
