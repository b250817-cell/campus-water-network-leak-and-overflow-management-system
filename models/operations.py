"""Operational tables: reports, incidents, history, crews, simulation state."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base
from models.base import UTCDateTime, utcnow


class Crew(Base):
    __tablename__ = "crews"
    __table_args__ = (
        CheckConstraint(
            "availability IN ('available', 'assigned')", name="ck_crews_availability"
        ),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    specialty: Mapped[str] = mapped_column(String, nullable=False, default="")
    availability: Mapped[str] = mapped_column(
        String, nullable=False, default="available"
    )


class Incident(Base):
    __tablename__ = "incidents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="open")
    source: Mapped[str] = mapped_column(String, nullable=False, default="manual")
    root_cause_id: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    root_cause_type: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    root_cause_label: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    root_cause_confidence: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    recommended_valve_id: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    isolation: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)
    crew_id: Mapped[Optional[str]] = mapped_column(
        String, ForeignKey("crews.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow
    )

    crew: Mapped[Optional[Crew]] = relationship("Crew")
    reports: Mapped[list["Report"]] = relationship(
        "Report", back_populates="incident", order_by="Report.id"
    )
    history: Mapped[list["IncidentHistory"]] = relationship(
        "IncidentHistory",
        back_populates="incident",
        order_by="(IncidentHistory.created_at, IncidentHistory.id)",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    building_id: Mapped[str] = mapped_column(
        String, ForeignKey("buildings.id"), nullable=False
    )
    report_type: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    reporter_name: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String, nullable=False, default="open")
    source: Mapped[str] = mapped_column(String, nullable=False, default="manual")
    incident_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow
    )

    incident: Mapped[Optional[Incident]] = relationship(
        "Incident", back_populates="reports"
    )


class IncidentHistory(Base):
    __tablename__ = "incident_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String, nullable=False)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow
    )

    incident: Mapped[Incident] = relationship("Incident", back_populates="history")


class SimulationState(Base):
    """Single-row table (``id`` is always 1) holding the simulator state."""

    __tablename__ = "simulation_state"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_simulation_state_single_row"),
        CheckConstraint(
            "state IN ('idle', 'running', 'completed')", name="ck_simulation_state"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    state: Mapped[str] = mapped_column(String, nullable=False, default="idle")
    incident_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True
    )
