"""Database engine, session factory, declarative base, and initialisation.

The module keeps one module-level ``engine`` and ``SessionLocal``. Tests (or
other callers) can point them at a different SQLite file with
``configure_database(path)``. Always access the engine as ``database.engine``
rather than ``from database import engine`` so a reconfiguration is seen.
"""

from __future__ import annotations

import logging
from typing import Iterator

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool

from config import get_settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    """Declarative base shared by every model."""


def _sqlite_url(db_path: str) -> str:
    if db_path in ("", ":memory:"):
        return "sqlite://"
    return f"sqlite:///{db_path}"


def make_engine(db_path: str) -> Engine:
    """Create a SQLite engine with foreign key enforcement switched on."""
    in_memory = db_path in ("", ":memory:")
    kwargs: dict = {"connect_args": {"check_same_thread": False}}
    if in_memory:
        # One shared connection so every session sees the same in-memory database.
        kwargs["poolclass"] = StaticPool
    new_engine = create_engine(_sqlite_url(db_path), **kwargs)

    @event.listens_for(new_engine, "connect")
    def _enable_foreign_keys(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return new_engine


engine: Engine = make_engine(get_settings().db_path)
SessionLocal: sessionmaker[Session] = sessionmaker(
    bind=engine, autoflush=False, expire_on_commit=False
)


def configure_database(db_path: str) -> Engine:
    """Point the module-level engine and ``SessionLocal`` at ``db_path``."""
    global engine
    old_engine = engine
    engine = make_engine(db_path)
    SessionLocal.configure(bind=engine)
    old_engine.dispose()
    return engine


def get_db() -> Iterator[Session]:
    """FastAPI dependency that yields a session and always closes it."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_simulation_state(session: Session) -> None:
    from models import SimulationState

    if session.get(SimulationState, 1) is None:
        session.add(SimulationState(id=1, state="idle", incident_id=None))
        session.commit()


def _seed_if_available(session: Session) -> None:
    """Call ``data.seed_data.seed_if_empty`` once task 2.3 provides it."""
    try:
        from data.seed_data import seed_if_empty
    except ImportError as exc:
        if exc.name not in ("data.seed_data", "data"):
            raise
        logger.warning("data.seed_data is not available yet; skipping seeding")
        return
    seed_if_empty(session)


def init_db() -> None:
    """Create missing tables, ensure the simulation row exists, then seed when empty."""
    import models  # noqa: F401  (registers every table on Base.metadata)

    Base.metadata.create_all(bind=engine)
    with SessionLocal() as session:
        try:
            _ensure_simulation_state(session)
            _seed_if_available(session)
        except Exception:
            session.rollback()
            raise
