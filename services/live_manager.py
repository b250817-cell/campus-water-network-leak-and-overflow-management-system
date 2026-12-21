"""In-process WebSocket connection manager for ``/ws/live``.

The manager only needs objects that provide ``async accept()`` and
``async send_text(str)``, so tests can use plain fakes instead of real sockets.
"""

import json
import logging
from datetime import datetime, timezone
from typing import Any, Mapping

from schemas.common import format_utc

logger = logging.getLogger(__name__)

StatusMap = Mapping[str, str]
StatusSnapshot = tuple[StatusMap, StatusMap]


def build_message(event: str, data: dict[str, Any] | None = None) -> str:
    """Serialize a Live_Event envelope: ``{"event", "timestamp", "data"}``."""
    return json.dumps(
        {
            "event": event,
            "timestamp": format_utc(datetime.now(timezone.utc)),
            "data": {} if data is None else data,
        }
    )


class LiveManager:
    """Holds the set of connected clients and pushes Live_Events to them."""

    def __init__(self) -> None:
        self.connections: set[Any] = set()

    async def connect(self, websocket: Any) -> None:
        """Accept the connection and add it to the broadcast set."""
        await websocket.accept()
        self.connections.add(websocket)

    def disconnect(self, websocket: Any) -> None:
        """Remove a client. Safe to call for a client that is not connected."""
        self.connections.discard(websocket)

    async def broadcast(self, event: str, data: dict[str, Any] | None = None) -> None:
        """Send one event to every client, dropping clients whose send fails."""
        message = build_message(event, data)  # serialize once
        for websocket in list(self.connections):  # iterate over a copy
            try:
                await websocket.send_text(message)
            except Exception:
                logger.warning("Dropping live client after failed send of %r", event)
                self.disconnect(websocket)

    async def send_to(self, websocket: Any, event: str, data: dict[str, Any] | None = None) -> bool:
        """Send one event to a single client.

        Returns True on success. On failure the client is removed from the
        connection set and False is returned.
        """
        try:
            await websocket.send_text(build_message(event, data))
        except Exception:
            logger.warning("Dropping live client after failed send of %r", event)
            self.disconnect(websocket)
            return False
        return True


# Shared instance used by services and routes.
live = LiveManager()


def diff_statuses(before: StatusSnapshot, after: StatusSnapshot) -> dict[str, dict[str, str]]:
    """Return the ids whose status in ``after`` differs from ``before``.

    Each snapshot is ``(node_status_by_id, edge_status_by_id)``. An id that is
    new in ``after`` counts as changed. The result holds the new status values.
    """
    before_nodes, before_edges = before
    after_nodes, after_edges = after
    return {
        "nodes": {k: v for k, v in after_nodes.items() if before_nodes.get(k) != v},
        "edges": {k: v for k, v in after_edges.items() if before_edges.get(k) != v},
    }


async def publish_topology_diff(
    before: StatusSnapshot,
    after: StatusSnapshot,
    manager: LiveManager | None = None,
) -> dict[str, dict[str, str]]:
    """Broadcast ``topology.updated`` with only the changed ids.

    Nothing is sent when no status changed. Returns the diff in both cases.
    """
    diff = diff_statuses(before, after)
    if diff["nodes"] or diff["edges"]:
        await (manager or live).broadcast("topology.updated", diff)
    return diff
