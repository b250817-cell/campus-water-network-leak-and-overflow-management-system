"""Topology schemas: React Flow payload and stored-record listings."""

from typing import Any

from pydantic import BaseModel, model_serializer

from schemas.common import (
    BuildingKind,
    EdgeStatus,
    NodeStatus,
    NodeType,
    ORMModel,
    ValveState,
)


class Position(BaseModel):
    x: float
    y: float


class TopologyNodeData(BaseModel):
    status: NodeStatus
    # Only present for valve nodes.
    state: ValveState | None = None
    # Only present for building nodes.
    is_academic: bool | None = None

    @model_serializer(mode="wrap")
    def _drop_unset_optionals(self, handler) -> dict[str, Any]:
        data = handler(self)
        return {k: v for k, v in data.items() if not (k in ("state", "is_academic") and v is None)}


class TopologyNode(BaseModel):
    id: str
    type: NodeType
    label: str
    position: Position
    data: TopologyNodeData


class TopologyEdgeData(BaseModel):
    status: EdgeStatus
    label: str | None = None


class TopologyEdge(BaseModel):
    id: str
    source: str
    target: str
    data: TopologyEdgeData


class TopologyResponse(BaseModel):
    """Body of ``GET /api/topology``."""

    nodes: list[TopologyNode]
    edges: list[TopologyEdge]


class TopologyUpdate(BaseModel):
    """Payload of the ``topology.updated`` live event (changed ids only)."""

    nodes: dict[str, NodeStatus] = {}
    edges: dict[str, EdgeStatus] = {}


# Stored records returned by /api/topology/{tanks,pipes,valves,buildings}
class TankRead(ORMModel):
    id: str
    label: str
    capacity_litres: float
    pos_x: float
    pos_y: float


class PipeRead(ORMModel):
    id: str
    label: str
    source_id: str
    target_id: str


class BuildingRead(ORMModel):
    id: str
    label: str
    kind: BuildingKind
    is_academic: bool
    pos_x: float
    pos_y: float
