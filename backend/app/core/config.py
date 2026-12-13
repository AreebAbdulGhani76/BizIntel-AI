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

    @field_validator("database_url")
    @classmethod
    def _use_psycopg_driver(cls, v: str) -> str:
        # Neon/Supabase hand out postgres:// or postgresql:// URLs; SQLAlchemy needs the psycopg driver.
        for prefix in ("postgresql://", "postgres://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()
