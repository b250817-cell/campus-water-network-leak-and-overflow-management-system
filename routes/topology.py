"""Topology routes: the React Flow payload and the stored-record listings."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from schemas.topology import BuildingRead, PipeRead, TankRead, TopologyResponse
from schemas.valve import ValveRecord
from services import topology_service

router = APIRouter(prefix="/api/topology", tags=["topology"])


@router.get("", response_model=TopologyResponse)
def get_topology(db: Session = Depends(get_db)) -> TopologyResponse:
    """Nodes and edges with statuses derived from valve states and active incidents."""
    return topology_service.build_topology(db)


@router.get("/tanks", response_model=list[TankRead])
def get_tanks(db: Session = Depends(get_db)):
    return topology_service.list_tanks(db)


@router.get("/pipes", response_model=list[PipeRead])
def get_pipes(db: Session = Depends(get_db)):
    return topology_service.list_pipes(db)


@router.get("/valves", response_model=list[ValveRecord])
def get_valves(db: Session = Depends(get_db)):
    return topology_service.list_valves(db)


@router.get("/buildings", response_model=list[BuildingRead])
def get_buildings(db: Session = Depends(get_db)):
    return topology_service.list_buildings(db)
