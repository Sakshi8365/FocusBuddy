from sqlalchemy import Column, Integer, String, ForeignKey
from app.database import Base


class Mission(Base):
    __tablename__ = "missions"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String)
    description = Column(String)

    duration_minutes = Column(Integer)
    reward_xp = Column(Integer)

    difficulty = Column(String)

    created_by = Column(Integer, ForeignKey("users.id"))