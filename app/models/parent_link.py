from __future__ import annotations

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, UniqueConstraint

from app.database import Base


class ParentChildLink(Base):
    __tablename__ = "parent_child_links"

    id = Column(Integer, primary_key=True, index=True)

    parent_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    child_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("parent_user_id", "child_user_id", name="uq_parent_child"),
    )
