from pydantic import BaseModel


class UserCreate(BaseModel):
    username: str
    email: str


class UserResponse(BaseModel):
    id: int
    username: str
    email: str
    xp: int
    level: int
    streak: int

    class Config:
        from_attributes = True