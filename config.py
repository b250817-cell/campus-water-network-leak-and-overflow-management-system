"""Environment-based settings for the HydroTrace backend."""

import os
from dataclasses import dataclass, field

DEFAULT_DB_PATH = "./hydrotrace.db"
DEFAULT_CORS_ORIGINS = "http://localhost:3000,http://localhost:5173"
DEFAULT_GRAPH_ENGINE_MODULE = "graph_engine"
DEFAULT_SIM_STEP_DELAY_MS = 300
DEFAULT_PORT = 8000


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(value: str | None, default: int) -> int:
    if value is None or not value.strip():
        return default
    try:
        return int(value.strip())
    except ValueError:
        return default


def _parse_origins(value: str | None) -> list[str]:
    raw = DEFAULT_CORS_ORIGINS if value is None else value
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@dataclass(frozen=True)
class Settings:
    db_path: str = DEFAULT_DB_PATH
    cors_origins: list[str] = field(default_factory=lambda: _parse_origins(None))
    force_mock: bool = False
    graph_engine_module: str = DEFAULT_GRAPH_ENGINE_MODULE
    sim_step_delay_ms: int = DEFAULT_SIM_STEP_DELAY_MS
    port: int = DEFAULT_PORT

    @classmethod
    def from_env(cls) -> "Settings":
        """Build settings from the current environment variables."""
        env = os.environ
        return cls(
            db_path=env.get("HYDROTRACE_DB_PATH") or DEFAULT_DB_PATH,
            cors_origins=_parse_origins(env.get("HYDROTRACE_CORS_ORIGINS")),
            force_mock=_parse_bool(env.get("HYDROTRACE_FORCE_MOCK")),
            graph_engine_module=env.get("HYDROTRACE_GRAPH_ENGINE_MODULE")
            or DEFAULT_GRAPH_ENGINE_MODULE,
            sim_step_delay_ms=max(
                0,
                _parse_int(
                    env.get("HYDROTRACE_SIM_STEP_DELAY_MS"), DEFAULT_SIM_STEP_DELAY_MS
                ),
            ),
            port=_parse_int(env.get("PORT"), DEFAULT_PORT),
        )


def get_settings() -> Settings:
    """Return settings read fresh from the environment (so tests can override)."""
    return Settings.from_env()


settings = get_settings()
