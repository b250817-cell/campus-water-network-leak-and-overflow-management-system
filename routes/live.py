"""WebSocket endpoint ``/ws/live`` for real-time Live_Events."""

from __future__ import annotations

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

import database
from models import SimulationState
from services.live_manager import live

router = APIRouter()


def _current_simulation_state() -> str:
    """Read the simulation state from the one-row ``simulation_state`` table."""
    with database.SessionLocal() as session:
        row = session.get(SimulationState, 1)
        return row.state if row is not None else "idle"


@router.websocket("/ws/live")
async def live_socket(websocket: WebSocket) -> None:
    """Greet the client, answer ``ping`` with ``pong``, and clean up on disconnect."""
    await live.connect(websocket)
    try:
        await live.send_to(
            websocket,
            "connection.established",
            {"simulation_state": _current_simulation_state()},
        )
        while True:
            text = await websocket.receive_text()
            if text.strip() == "ping":
                await live.send_to(websocket, "pong", {})
    except WebSocketDisconnect:
        pass
    finally:
        live.disconnect(websocket)
