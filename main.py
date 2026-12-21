"""HydroTrace backend application entry point."""

from __future__ import annotations

import importlib
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from config import get_settings
from database import init_db

logger = logging.getLogger(__name__)

# Router modules to include. Each module must expose a ``router`` attribute.
# Later tasks add their module here, for example "routes.reports".
ROUTER_MODULES: list[str] = [
    "routes.live",
    "routes.reports",
    "routes.topology",
    "routes.crews",
    "routes.incidents",
    "routes.valves",
    "routes.dashboard",
    "routes.simulator",
]


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Create tables and seed data on startup, using the configured database."""
    init_db()
    yield


def register_routers(app: FastAPI, modules: list[str] | None = None) -> None:
    """Include the ``router`` of every module in ``modules`` (default ``ROUTER_MODULES``).

    A module that does not exist yet is skipped with a warning. Any other
    import error is raised so real bugs are not hidden.
    """
    for module_name in ROUTER_MODULES if modules is None else modules:
        try:
            module = importlib.import_module(module_name)
        except ModuleNotFoundError as exc:
            if exc.name is not None and module_name.startswith(exc.name):
                logger.warning("Router module %s not found; skipping", module_name)
                continue
            raise
        app.include_router(module.router)


async def database_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Roll back any session attached to the request and return HTTP 500."""
    logger.error("Database error on %s %s", request.method, request.url.path, exc_info=exc)
    session = getattr(request.state, "db", None)
    if session is not None:
        try:
            session.rollback()
        except Exception:  # pragma: no cover - best effort
            logger.exception("Rollback failed")
    return JSONResponse(status_code=500, content={"detail": "Database error"})


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Return HTTP 500 for any exception not handled elsewhere."""
    logger.error("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


def create_app() -> FastAPI:
    """Build the FastAPI application."""
    settings = get_settings()
    application = FastAPI(title="HydroTrace Backend", lifespan=lifespan)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.add_exception_handler(SQLAlchemyError, database_error_handler)
    application.add_exception_handler(Exception, unhandled_error_handler)

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    register_routers(application)
    return application


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=get_settings().port)
