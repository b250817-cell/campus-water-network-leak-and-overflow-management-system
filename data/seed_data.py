"""Seed data for the sample campus network and maintenance crews.

The network is the directed supply graph from the design: tank T1 feeds the
mainline valve V1, the mainline junction J1, the branch valves V2 and V3, the
wings, and then the buildings. Node and pipe ids share one string namespace.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import Building, Crew, Junction, Pipe, Tank, Valve

TANK_CAPACITY_LITRES = 50000

TANKS: list[dict[str, Any]] = [
    {
        "id": "T1",
        "label": "Tank T1",
        "capacity_litres": TANK_CAPACITY_LITRES,
        "pos_x": 400,
        "pos_y": 0,
    },
]

JUNCTIONS: list[dict[str, Any]] = [
    {"id": "J1", "label": "Mainline Junction", "pos_x": 400, "pos_y": 200},
]

BUILDINGS: list[dict[str, Any]] = [
    {"id": "WA", "label": "Wing A", "kind": "wing", "is_academic": False,
     "pos_x": 200, "pos_y": 400},
    {"id": "WB", "label": "Wing B", "kind": "wing", "is_academic": False,
     "pos_x": 600, "pos_y": 400},
    {"id": "A1", "label": "Block A1", "kind": "block", "is_academic": True,
     "pos_x": 100, "pos_y": 520},
    {"id": "A2", "label": "CS Lab A2", "kind": "lab", "is_academic": True,
     "pos_x": 300, "pos_y": 520},
    {"id": "B1", "label": "Block B1", "kind": "block", "is_academic": True,
     "pos_x": 480, "pos_y": 520},
    {"id": "B2", "label": "Block B2", "kind": "block", "is_academic": True,
     "pos_x": 600, "pos_y": 520},
    {"id": "B3", "label": "Hostel B3", "kind": "hostel", "is_academic": False,
     "pos_x": 720, "pos_y": 520},
]

VALVES: list[dict[str, Any]] = [
    {"id": "V1", "label": "Valve V1 (Mainline)", "state": "open",
     "pos_x": 400, "pos_y": 100},
    {"id": "V2", "label": "Valve V2 (Branch A)", "state": "open",
     "pos_x": 200, "pos_y": 300},
    {"id": "V3", "label": "Valve V3 (Branch B)", "state": "open",
     "pos_x": 600, "pos_y": 300},
]

PIPES: list[dict[str, Any]] = [
    {"id": "P1", "label": "Tank outlet", "source_id": "T1", "target_id": "V1"},
    {"id": "P2", "label": "Mainline", "source_id": "V1", "target_id": "J1"},
    {"id": "P3", "label": "Branch A feed", "source_id": "J1", "target_id": "V2"},
    {"id": "P4", "label": "Branch B feed", "source_id": "J1", "target_id": "V3"},
    {"id": "P5", "label": "Branch B", "source_id": "V3", "target_id": "WB"},
    {"id": "P6", "label": "Branch A", "source_id": "V2", "target_id": "WA"},
    {"id": "P7", "label": "Wing A to Block A1", "source_id": "WA", "target_id": "A1"},
    {"id": "P8", "label": "Wing A to CS Lab A2", "source_id": "WA", "target_id": "A2"},
    {"id": "P9", "label": "Wing B to Block B1", "source_id": "WB", "target_id": "B1"},
    {"id": "P10", "label": "Wing B to Block B2", "source_id": "WB", "target_id": "B2"},
    {"id": "P11", "label": "Wing B to Hostel B3", "source_id": "WB", "target_id": "B3"},
]

CREWS: list[dict[str, Any]] = [
    {"id": "C1", "name": "Alpha Team", "specialty": "Pipe repair",
     "availability": "available"},
    {"id": "C2", "name": "Bravo Team", "specialty": "Valve maintenance",
     "availability": "available"},
    {"id": "C3", "name": "Charlie Team", "specialty": "Leak detection",
     "availability": "available"},
]

_TOPOLOGY_MODELS = (Tank, Junction, Building, Valve, Pipe)


def _topology_is_empty(session: Session) -> bool:
    """True when every topology table has no rows."""
    for model in _TOPOLOGY_MODELS:
        count = session.execute(select(func.count()).select_from(model)).scalar_one()
        if count:
            return False
    return True


def seed_if_empty(session: Session) -> bool:
    """Insert the sample network and crews when the topology tables are empty.

    Returns True when data was inserted and False when existing data was left
    untouched. The insert is committed as one transaction.
    """
    if not _topology_is_empty(session):
        return False

    try:
        session.add_all(Tank(**row) for row in TANKS)
        session.add_all(Junction(**row) for row in JUNCTIONS)
        session.add_all(Building(**row) for row in BUILDINGS)
        session.add_all(Valve(**row) for row in VALVES)
        session.add_all(Pipe(**row) for row in PIPES)
        for row in CREWS:
            if session.get(Crew, row["id"]) is None:
                session.add(Crew(**row))
        session.commit()
    except Exception:
        session.rollback()
        raise
    return True
