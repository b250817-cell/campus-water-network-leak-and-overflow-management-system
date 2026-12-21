"""Report logic: create, list with filters, get, update status, delete.

Mutating functions are async because they broadcast the matching Live_Event
(``report.created``, ``report.updated``, ``report.deleted``) after the commit.
On a database error the session is rolled back, nothing is broadcast, and the
error is re-raised so the global handler can return HTTP 500.
"""

from __future__ import annotations

import logging
from enum import Enum
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models import Building, Report, utcnow
from schemas.common import ReportSource, ReportStatus, ReportType
from schemas.report import ReportCreate, ReportRead
from services.live_manager import live

logger = logging.getLogger(__name__)


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def _value(item: Enum | str | None) -> str | None:
    """Plain string for an enum member or string, None stays None."""
    return getattr(item, "value", item)


def report_payload(report: Report) -> dict[str, Any]:
    """JSON-ready report dictionary, used for ``report.created``/``updated``."""
    return ReportRead.model_validate(report).model_dump(mode="json")


def _commit(db: Session) -> None:
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise


def _get_or_404(db: Session, report_id: int) -> Report:
    report = db.get(Report, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found")
    return report


def _unknown_building(building_id: str) -> HTTPException:
    return HTTPException(
        status_code=422,
        detail=[
            {
                "loc": ["body", "building_id"],
                "msg": f"Building '{building_id}' does not exist",
                "type": "value_error",
            }
        ],
    )


# --------------------------------------------------------------------------
# Queries
# --------------------------------------------------------------------------
def list_reports(
    db: Session,
    status: ReportStatus | str | None = None,
    report_type: ReportType | str | None = None,
    building_id: str | None = None,
) -> list[Report]:
    """All reports ordered by id, keeping only those matching every filter given."""
    stmt = select(Report).order_by(Report.id)
    if status is not None:
        stmt = stmt.where(Report.status == _value(status))
    if report_type is not None:
        stmt = stmt.where(Report.report_type == _value(report_type))
    if building_id is not None:
        stmt = stmt.where(Report.building_id == building_id)
    return list(db.scalars(stmt))


def get_report(db: Session, report_id: int) -> Report:
    """The report with this id, or HTTP 404 ``Report not found``."""
    return _get_or_404(db, report_id)


# --------------------------------------------------------------------------
# Mutations
# --------------------------------------------------------------------------
async def create_report(
    db: Session,
    payload: ReportCreate,
    source: ReportSource | str = ReportSource.manual,
) -> Report:
    """Store a new ``open`` report and broadcast ``report.created``.

    HTTP 422 (naming ``body.building_id``) when the building does not exist.
    """
    if db.get(Building, payload.building_id) is None:
        raise _unknown_building(payload.building_id)

    report = Report(
        building_id=payload.building_id,
        report_type=_value(payload.report_type),
        description=payload.description,
        reporter_name=payload.reporter_name,
        status=ReportStatus.open.value,
        source=_value(source),
    )
    db.add(report)
    _commit(db)
    db.refresh(report)
    await live.broadcast("report.created", report_payload(report))
    return report


async def update_report_status(
    db: Session, report_id: int, status: ReportStatus | str
) -> Report:
    """Set the report status and broadcast ``report.updated``. 404 if unknown."""
    report = _get_or_404(db, report_id)
    report.status = _value(status)
    report.updated_at = utcnow()
    _commit(db)
    db.refresh(report)
    await live.broadcast("report.updated", report_payload(report))
    return report


async def delete_report(db: Session, report_id: int) -> None:
    """Delete the report and broadcast ``report.deleted``. 404 if unknown."""
    report = _get_or_404(db, report_id)
    deleted_id = report.id
    db.delete(report)
    _commit(db)
    await live.broadcast("report.deleted", {"id": deleted_id})
