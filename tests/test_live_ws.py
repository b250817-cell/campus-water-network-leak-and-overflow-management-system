"""Example tests for the ``/ws/live`` WebSocket endpoint."""

from __future__ import annotations

from datetime import datetime

from services.live_manager import live


def test_greeting_contains_simulation_state(client) -> None:
    with client.websocket_connect("/ws/live") as ws:
        message = ws.receive_json()
    assert message["event"] == "connection.established"
    assert message["data"] == {"simulation_state": "idle"}


def test_message_uses_envelope_keys(client) -> None:
    with client.websocket_connect("/ws/live") as ws:
        message = ws.receive_json()
    assert set(message) == {"event", "timestamp", "data"}
    assert message["timestamp"].endswith("Z")
    datetime.fromisoformat(message["timestamp"].replace("Z", "+00:00"))


def test_ping_gets_pong(client) -> None:
    with client.websocket_connect("/ws/live") as ws:
        ws.receive_json()  # greeting
        ws.send_text("ping")
        reply = ws.receive_json()
    assert reply["event"] == "pong"
    assert reply["data"] == {}
    assert set(reply) == {"event", "timestamp", "data"}


def test_disconnected_client_is_removed(client) -> None:
    before = len(live.connections)
    with client.websocket_connect("/ws/live") as ws:
        ws.receive_json()
        assert len(live.connections) == before + 1
    assert len(live.connections) == before
