from typing import Optional

from pydantic import BaseModel, Field


class MissionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    duration_minutes: int = Field(ge=1, le=240)
    reward_xp: int = Field(ge=0, le=10000)
    difficulty: str = Field(default="easy", max_length=32)


class MissionResponse(BaseModel):
    id: int
    title: str
    description: str
    duration_minutes: int
    reward_xp: int
    difficulty: str
    created_by: Optional[int]

    class Config:
        from_attributes = True