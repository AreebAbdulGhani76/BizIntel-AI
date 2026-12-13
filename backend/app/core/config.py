from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/bizintel"

    llm_provider: str = "groq"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    # Used when groq_model hits its daily quota (Groq limits each model separately). Empty disables it.
    groq_fallback_model: str = "openai/gpt-oss-20b"
    llm_temperature: float = 0.1

    max_upload_mb: int = 10
    max_rows: int = 200_000
    max_columns: int = 200
    dataset_cache_size: int = 20
    # An analysis still running after this long is marked failed (e.g. its serverless function hit its time limit).
    stale_run_minutes: int = 10

    cors_origins: str = "http://localhost:3000"
    frontend_url: str = "http://localhost:3010"

    @field_validator("cors_origins")
    @classmethod
    def _normalize_origins(cls, v: str) -> str:
        # Browsers send the Origin header as scheme://host with no trailing slash; match that exactly.
        return ",".join(_with_scheme(o) for o in v.split(",") if o.strip())

    @field_validator("frontend_url")
    @classmethod
    def _normalize_frontend_url(cls, v: str) -> str:
        return _with_scheme(v)

    @field_validator("database_url")
    @classmethod
    def _use_psycopg_driver(cls, v: str) -> str:
        # Neon/Supabase hand out postgres:// or postgresql:// URLs; SQLAlchemy needs the psycopg driver.
        for prefix in ("postgresql://", "postgres://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v


def _with_scheme(url: str) -> str:
    """'my-app.vercel.app/' -> 'https://my-app.vercel.app' (localhost defaults to http)."""
    url = url.strip().rstrip("/")
    if url and "://" not in url:
        url = ("http://" if url.startswith(("localhost", "127.0.0.1")) else "https://") + url
    return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
