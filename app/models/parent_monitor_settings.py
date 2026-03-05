from __future__ import annotations

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, UniqueConstraint

from app.database import Base


class ParentMonitorSettings(Base):
    __tablename__ = "parent_monitor_settings"

    id = Column(Integer, primary_key=True, index=True)
    parent_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    child_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    min_streak = Column(Integer, default=1, nullable=False)
    min_weekly_minutes = Column(Integer, default=120, nullable=False)

    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("parent_user_id", "child_user_id", name="uq_parent_monitor_settings"),
    )
