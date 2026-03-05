from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class FocusStart(BaseModel):
    mission_id: int


class FocusComplete(BaseModel):
    session_id: int
    pause_count: int = Field(default=0, ge=0, le=1000)
    distraction_count: int = Field(default=0, ge=0, le=5000)
    recovery_count: int = Field(default=0, ge=0, le=1000)
    planned_seconds: int = Field(default=0, ge=0, le=86400)
    actual_seconds: int = Field(default=0, ge=0, le=86400)
    reminder_opt_in: bool = False


class FocusSessionHistoryItem(BaseModel):
    id: int
    mission_id: int
    mission_title: str
    duration_minutes: int
    reward_xp: int
    start_time: datetime
    end_time: Optional[datetime]
    completed: bool
    pause_count: int = 0
    distraction_count: int = 0
    recovery_count: int = 0
    planned_seconds: int = 0
    actual_seconds: int = 0
    completion_ratio: float = 0.0


class DashboardSummary(BaseModel):
    xp: int
    level: int
    streak: int
    sessions_completed: int
    minutes_focused_today: int
    minutes_focused_week: int
