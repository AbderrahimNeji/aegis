"""Runtime configuration, read from environment variables prefixed with AEGIS_."""

from functools import lru_cache

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-secret-change-me"  # noqa: S105  (refused in production, see below)
MIN_SECRET_CHARS = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AEGIS_", env_file=".env", extra="ignore")

    env: str = "dev"
    database_url: str = "sqlite:///./aegis.db"
    secret_key: str = DEV_SECRET
    # Fernet key used to encrypt target API keys at rest. Derived from secret_key when empty.
    encryption_key: str = ""
    access_token_minutes: int = 60 * 24

    # Campaign execution: "inline" runs in the API process (dev, tests), "celery" uses workers.
    executor: str = "inline"
    redis_url: str = "redis://localhost:6379/0"
    # Pause between two attacks: protects the target from bursts and makes the live console readable.
    attack_delay_ms: int = 0

    # Which applications may be called: any | public | demo (see services/net.py). Empty: any in dev, public in prod.
    targets: str = Field(default="", pattern="^(|any|public|demo)$")
    # Limits per minute; 0 turns one off.
    auth_per_minute: int = 20  # sign-ins and sign-ups per address, sign-ins per account
    attacks_per_minute: int = 60  # playground and connection tests per workspace
    shield_per_minute: int = 600  # requests per Shield key, messages to the demo bots per address
    max_active_scans: int = 3  # per workspace

    # Pluggable LLM provider: mock (offline, deterministic), openai (any OpenAI-compatible API), anthropic.
    llm_provider: str = "mock"
    llm_model: str = ""
    llm_api_key: str = ""
    llm_base_url: str = ""

    # Aegis Shield. Without a model in this folder, Shield runs with its rules only.
    shield_model_dir: str = "../ml/models/shield"
    shield_public_url: str = "http://localhost:8001"

    github_client_id: str = ""
    github_client_secret: str = ""
    public_api_url: str = "http://localhost:8000"
    frontend_url: str = "http://localhost:3000"
    cors_origins: str = "http://localhost:3000"

    @model_validator(mode="after")
    def _no_default_secret_in_prod(self) -> "Settings":
        weak = "change-me" in self.secret_key or len(self.secret_key) < MIN_SECRET_CHARS
        if self.env == "prod" and weak:
            raise ValueError(f"set AEGIS_SECRET_KEY to a random value of at least {MIN_SECRET_CHARS} characters")
        return self

    @property
    def target_policy(self) -> str:
        return self.targets or ("public" if self.env == "prod" else "any")


@lru_cache
def get_settings() -> Settings:
    return Settings()
