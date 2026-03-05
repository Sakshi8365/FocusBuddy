from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer

from app.database import Base


class FocusSessionTelemetry(Base):
    __tablename__ = "focus_session_telemetry"

    session_id = Column(Integer, ForeignKey("focus_sessions.id"), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    pause_count = Column(Integer, default=0, nullable=False)
    distraction_count = Column(Integer, default=0, nullable=False)
    recovery_count = Column(Integer, default=0, nullable=False)

    planned_seconds = Column(Integer, default=0, nullable=False)
    actual_seconds = Column(Integer, default=0, nullable=False)
    completion_ratio = Column(Float, default=0.0, nullable=False)

    reminder_opt_in = Column(Boolean, default=False, nullable=False)

    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
