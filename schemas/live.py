"""Live WebSocket event envelope."""

from typing import Any

from pydantic import BaseModel

from schemas.common import UTCDatetime


class LiveEvent(BaseModel):
    """Every message on ``/ws/live`` has exactly these fields."""

    event: str
    timestamp: UTCDatetime
    data: dict[str, Any]
