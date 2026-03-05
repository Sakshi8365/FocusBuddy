from __future__ import annotations

from pydantic import BaseModel, Field

from app.schemas.user_schema import UserResponse


class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class RecoveryRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class RecoveryConfirm(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    code: str = Field(min_length=4, max_length=32)
    new_password: str = Field(min_length=8, max_length=128)
