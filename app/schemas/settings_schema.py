from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class SettingsResponse(BaseModel):
    focus_minutes: int
    break_minutes: int

    class Config:
        from_attributes = True


class SettingsUpdate(BaseModel):
    focus_minutes: Optional[int] = Field(default=None, ge=5, le=180)
    break_minutes: Optional[int] = Field(default=None, ge=1, le=60)
