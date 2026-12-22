from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


@lru_cache
def get_engine() -> Engine:
    s = get_settings()
    args: dict = {"connect_timeout": 5}
    if s.db_ssl_ca:
        args["ssl"] = {"ca": s.db_ssl_ca}
    return create_engine(
        s.database_url, pool_size=5, max_overflow=10, pool_pre_ping=True, pool_recycle=1800, connect_args=args
    )


@lru_cache
def session_factory() -> sessionmaker[Session]:
    return sessionmaker(get_engine(), expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """One session per request; anything uncommitted is rolled back when the session closes."""
    with session_factory()() as db:
        yield db
