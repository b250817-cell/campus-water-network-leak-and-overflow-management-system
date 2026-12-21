"""Basic application checks: health, docs, CORS, and error handlers."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

import main


def test_health(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_docs_available(client: TestClient) -> None:
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200


def test_cors_preflight_default_origin(client: TestClient) -> None:
    response = client.options(
        "/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "POST" in response.headers["access-control-allow-methods"]
    assert "content-type" in response.headers["access-control-allow-headers"].lower()


def test_cors_custom_origin(db_path: str, monkeypatch) -> None:
    monkeypatch.setenv("HYDROTRACE_CORS_ORIGINS", "https://example.test")
    with TestClient(main.create_app()) as custom:
        response = custom.options(
            "/health",
            headers={
                "Origin": "https://example.test",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert response.headers["access-control-allow-origin"] == "https://example.test"


def test_lifespan_initialises_temp_database(client: TestClient, db_path: str) -> None:
    import os

    assert os.path.exists(db_path)


def _app_with_failing_routes() -> FastAPI:
    application = main.create_app()

    @application.get("/boom-db")
    def boom_db() -> None:
        raise SQLAlchemyError("write failed")

    @application.get("/boom")
    def boom() -> None:
        raise RuntimeError("unexpected")

    return application


def test_sqlalchemy_error_returns_500(db_path: str) -> None:
    with TestClient(_app_with_failing_routes(), raise_server_exceptions=False) as c:
        response = c.get("/boom-db")
    assert response.status_code == 500
    assert response.json() == {"detail": "Database error"}


def test_unhandled_error_returns_500(db_path: str) -> None:
    with TestClient(_app_with_failing_routes(), raise_server_exceptions=False) as c:
        response = c.get("/boom")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


def test_register_routers_skips_missing_module() -> None:
    application = FastAPI()
    main.register_routers(application, ["routes.does_not_exist_yet"])
    assert application.routes  # only the default docs routes, no crash
