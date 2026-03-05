from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from jose import jwt
from passlib.context import CryptContext

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

# NOTE: bcrypt backend compatibility is finicky across bcrypt/passlib versions on Windows.
# pbkdf2_sha256 is widely supported and avoids native/interop issues.
_pwd_context = CryptContext(schemes=["pbkdf2_sha256"], deprecated="auto")


def get_jwt_secret() -> str:
    # For local development, a fallback secret keeps things simple.
    # For anything deployed/shared, set FOCUSQUEST_JWT_SECRET to a strong value.
    secret = os.environ.get("FOCUSQUEST_JWT_SECRET")
    if secret and len(secret) >= 16:
        return secret

    return os.environ.get("FOCUSQUEST_JWT_DEV_SECRET", "focusquest-dev-secret-change-me")


def hash_password(password: str) -> str:
    return _pwd_context.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    return _pwd_context.verify(password, password_hash)


def create_access_token(
    *,
    subject: str,
    extra_claims: Optional[Dict[str, Any]] = None,
    expires_minutes: int = ACCESS_TOKEN_EXPIRE_MINUTES,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=expires_minutes)

    payload: Dict[str, Any] = {
        "sub": subject,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    if extra_claims:
        payload.update(extra_claims)

    return jwt.encode(payload, get_jwt_secret(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> Dict[str, Any]:
    return jwt.decode(token, get_jwt_secret(), algorithms=[ALGORITHM])
