import logging

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.routes import router
from app.core.config import get_settings
from app.database.session import engine

logging.basicConfig(level=logging.INFO)
settings = get_settings()

app = FastAPI(title="BizIntel AI", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
                   allow_methods=["*"], allow_headers=["*"])
app.include_router(router)


@app.get("/", include_in_schema=False)
def root():
    """The backend is an API; send people who open it in a browser to the web app."""
    return RedirectResponse(settings.frontend_url)


@app.get("/api/health")
def health():
    db_ok, db_error = True, None
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1 FROM analyses LIMIT 1"))
    except Exception as exc:
        db_ok, db_error = False, str(exc).splitlines()[0]
    return {"status": "ok", "database": db_ok, "database_error": db_error,
            "llm_configured": bool(settings.groq_api_key), "llm_model": settings.groq_model}
