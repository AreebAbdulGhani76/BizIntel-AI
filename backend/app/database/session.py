from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

_url = get_settings().database_url
# prepare_threshold=None keeps psycopg compatible with PgBouncer/Supabase transaction pooling.
_connect_args = {"prepare_threshold": None}
if any(h in _url for h in ("supabase", "neon.tech")) and "sslmode" not in _url:
    _connect_args["sslmode"] = "require"
engine = create_engine(_url, pool_pre_ping=True, pool_size=5, max_overflow=5, connect_args=_connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def session_scope() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
