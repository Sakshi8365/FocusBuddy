from __future__ import annotations

from pydantic import BaseModel, Field


class PrivacySettingsResponse(BaseModel):
    retention_days: int

    class Config:
        from_attributes = True


class PrivacySettingsUpdate(BaseModel):
    retention_days: int = Field(ge=7, le=3650)
