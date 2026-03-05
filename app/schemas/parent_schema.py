from __future__ import annotations

from pydantic import BaseModel, Field


class ParentSecurityResponse(BaseModel):
    has_pin: bool
    require_pin_for_reports: bool


class ParentSecurityUpdate(BaseModel):
    pin: str | None = Field(default=None, min_length=4, max_length=32)
    clear_pin: bool = False
    require_pin_for_reports: bool | None = None


class ParentPinVerifyRequest(BaseModel):
    pin: str = Field(min_length=4, max_length=32)


class ParentMonitorSettingsResponse(BaseModel):
    min_streak: int
    min_weekly_minutes: int

    class Config:
        from_attributes = True


class ParentMonitorSettingsUpdate(BaseModel):
    min_streak: int | None = Field(default=None, ge=0, le=30)
    min_weekly_minutes: int | None = Field(default=None, ge=0, le=5000)
