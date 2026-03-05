from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String

from app.database import Base


class ParentSecurity(Base):
    __tablename__ = "parent_security"

    parent_user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    pin_hash = Column(String, nullable=True)
    require_pin_for_reports = Column(Boolean, default=True, nullable=False)

    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
