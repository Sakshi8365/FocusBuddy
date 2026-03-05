from datetime import datetime, timedelta
import secrets

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.models.focus_session import FocusSession
from app.models.focus_session_telemetry import FocusSessionTelemetry
from app.models.mission import Mission
from app.models.parent_monitor_settings import ParentMonitorSettings
from app.models.parent_link import ParentChildLink
from app.models.parent_security import ParentSecurity
from app.models.recovery_code import RecoveryCode
from app.models.user import User
from app.models.user_auth import UserAuth
from app.models.user_privacy import UserPrivacySettings
from app.models.user_settings import UserSettings
from app.schemas.auth_schema import (
    LoginRequest,
    RecoveryConfirm,
    RecoveryRequest,
    RegisterRequest,
    TokenResponse,
)
from app.schemas.focus_schema import DashboardSummary, FocusSessionHistoryItem
from app.schemas.parent_schema import (
    ParentMonitorSettingsResponse,
    ParentMonitorSettingsUpdate,
    ParentPinVerifyRequest,
    ParentSecurityResponse,
    ParentSecurityUpdate,
)
from app.schemas.privacy_schema import PrivacySettingsResponse, PrivacySettingsUpdate
from app.schemas.settings_schema import SettingsResponse, SettingsUpdate
from app.schemas.user_schema import UserResponse
from app.security import create_access_token, hash_password, verify_password

router = APIRouter()


def _get_or_create_settings(db: Session, user_id: int) -> UserSettings:
    settings = db.query(UserSettings).filter(UserSettings.user_id == user_id).first()
    if settings:
        return settings

    settings = UserSettings(user_id=user_id)
    db.add(settings)
    db.commit()
    db.refresh(settings)
    return settings


def _get_or_create_privacy_settings(db: Session, user_id: int) -> UserPrivacySettings:
    privacy = db.query(UserPrivacySettings).filter(UserPrivacySettings.user_id == user_id).first()
    if privacy:
        return privacy

    privacy = UserPrivacySettings(user_id=user_id)
    db.add(privacy)
    db.commit()
    db.refresh(privacy)
    return privacy


def _get_or_create_parent_security(db: Session, parent_user_id: int) -> ParentSecurity:
    security = db.query(ParentSecurity).filter(ParentSecurity.parent_user_id == parent_user_id).first()
    if security:
        return security

    security = ParentSecurity(parent_user_id=parent_user_id)
    db.add(security)
    db.commit()
    db.refresh(security)
    return security


def _get_linked_child(db: Session, parent_user_id: int, child_id: int) -> User:
    link = (
        db.query(ParentChildLink)
        .filter(
            ParentChildLink.parent_user_id == parent_user_id,
            ParentChildLink.child_user_id == child_id,
        )
        .first()
    )
    if not link:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Child not found")

    child = db.query(User).filter(User.id == child_id).first()
    if not child:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Child not found")

    return child


def _get_or_create_monitor_settings(
    db: Session,
    parent_user_id: int,
    child_user_id: int,
) -> ParentMonitorSettings:
    settings = (
        db.query(ParentMonitorSettings)
        .filter(
            ParentMonitorSettings.parent_user_id == parent_user_id,
            ParentMonitorSettings.child_user_id == child_user_id,
        )
        .first()
    )
    if settings:
        return settings

    settings = ParentMonitorSettings(parent_user_id=parent_user_id, child_user_id=child_user_id)
    db.add(settings)
    db.commit()
    db.refresh(settings)
    return settings


def _assert_parent_pin(db: Session, parent_user_id: int, pin: str | None) -> None:
    security = _get_or_create_parent_security(db, parent_user_id)
    if not security.require_pin_for_reports:
        return
    if not security.pin_hash:
        return
    if not pin or not verify_password(pin, security.pin_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Parent PIN required",
        )


def _period_window_start(period: str, now: datetime) -> datetime:
    period_key = str(period or "7d").lower()
    if period_key == "today":
        return datetime.combine(now.date(), datetime.min.time())
    if period_key == "30d":
        return now - timedelta(days=30)
    if period_key == "7d":
        return now - timedelta(days=7)
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Invalid period. Use one of: today, 7d, 30d",
    )


@router.post("/auth/register", response_model=TokenResponse)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    existing_user = (
        db.query(User)
        .filter((User.username == payload.username) | (User.email == payload.email))
        .first()
    )
    if existing_user:
        existing_auth = db.query(UserAuth).filter(UserAuth.user_id == existing_user.id).first()
        # Upgrade path for legacy users created before password auth existed.
        if (
            existing_auth is None
            and existing_user.username == payload.username
            and existing_user.email == payload.email
        ):
            db.add(UserAuth(user_id=existing_user.id, password_hash=hash_password(payload.password)))
            db.commit()

            token = create_access_token(
                subject=str(existing_user.id),
                extra_claims={"email": existing_user.email},
            )
            return TokenResponse(access_token=token, user=existing_user)

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User with that username or email already exists",
        )

    new_user = User(username=payload.username, email=payload.email)
    db.add(new_user)

    try:
        db.flush()
        db.add(UserAuth(user_id=new_user.id, password_hash=hash_password(payload.password)))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User with that username or email already exists",
        )

    db.refresh(new_user)

    token = create_access_token(subject=str(new_user.id), extra_claims={"email": new_user.email})
    return TokenResponse(access_token=token, user=new_user)


@router.post("/auth/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    auth = db.query(UserAuth).filter(UserAuth.user_id == user.id).first()
    if not auth or not verify_password(payload.password, auth.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token(subject=str(user.id), extra_claims={"email": user.email})
    return TokenResponse(access_token=token, user=user)


@router.post("/auth/recover/request")
def request_recovery_code(payload: RecoveryRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email).first()
    generic_message = {
        "message": "If this email exists, a recovery code has been generated."
    }
    if not user:
        return generic_message

    code_plain = "".join(secrets.choice("0123456789") for _ in range(6))
    recovery = RecoveryCode(
        user_id=user.id,
        code_hash=hash_password(code_plain),
        expires_at=datetime.utcnow() + timedelta(minutes=15),
    )
    db.add(recovery)
    db.commit()

    # Local-only recovery helper. In production this should be emailed.
    return {**generic_message, "dev_recovery_code": code_plain}


@router.post("/auth/recover/confirm")
def confirm_recovery_code(payload: RecoveryConfirm, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid recovery request",
        )

    now = datetime.utcnow()
    recovery = (
        db.query(RecoveryCode)
        .filter(
            RecoveryCode.user_id == user.id,
            RecoveryCode.used_at.is_(None),
            RecoveryCode.expires_at >= now,
        )
        .order_by(RecoveryCode.created_at.desc())
        .first()
    )
    if not recovery or not verify_password(payload.code, recovery.code_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired recovery code",
        )

    auth = db.query(UserAuth).filter(UserAuth.user_id == user.id).first()
    if not auth:
        auth = UserAuth(user_id=user.id, password_hash=hash_password(payload.new_password))
        db.add(auth)
    else:
        auth.password_hash = hash_password(payload.new_password)

    recovery.used_at = now
    db.commit()
    return {"message": "Password updated successfully"}


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/me/settings", response_model=SettingsResponse)
def get_my_settings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _get_or_create_settings(db, current_user.id)


@router.patch("/me/settings", response_model=SettingsResponse)
def update_my_settings(
    payload: SettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = _get_or_create_settings(db, current_user.id)

    if payload.focus_minutes is not None:
        settings.focus_minutes = payload.focus_minutes
    if payload.break_minutes is not None:
        settings.break_minutes = payload.break_minutes

    db.commit()
    db.refresh(settings)
    return settings


@router.get("/me/privacy", response_model=PrivacySettingsResponse)
def get_my_privacy_settings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _get_or_create_privacy_settings(db, current_user.id)


@router.patch("/me/privacy", response_model=PrivacySettingsResponse)
def update_my_privacy_settings(
    payload: PrivacySettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    privacy = _get_or_create_privacy_settings(db, current_user.id)
    privacy.retention_days = payload.retention_days
    db.commit()
    db.refresh(privacy)
    return privacy


@router.post("/me/privacy/purge")
def purge_old_focus_data(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    privacy = _get_or_create_privacy_settings(db, current_user.id)
    cutoff = datetime.utcnow() - timedelta(days=int(privacy.retention_days))

    old_sessions = (
        db.query(FocusSession)
        .filter(
            FocusSession.user_id == current_user.id,
            FocusSession.end_time.isnot(None),
            FocusSession.end_time < cutoff,
        )
        .all()
    )
    old_session_ids = [s.id for s in old_sessions]
    if old_session_ids:
        (
            db.query(FocusSessionTelemetry)
            .filter(FocusSessionTelemetry.session_id.in_(old_session_ids))
            .delete(synchronize_session=False)
        )
        (
            db.query(FocusSession)
            .filter(FocusSession.id.in_(old_session_ids))
            .delete(synchronize_session=False)
        )
        db.commit()

    return {
        "message": "Old focus data purged",
        "deleted_sessions": len(old_session_ids),
        "retention_days": int(privacy.retention_days),
    }


@router.post("/parent/children", response_model=UserResponse)
def parent_create_child(
    payload: RegisterRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing_user = (
        db.query(User)
        .filter((User.username == payload.username) | (User.email == payload.email))
        .first()
    )
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User with that username or email already exists",
        )

    child = User(username=payload.username, email=payload.email)
    db.add(child)

    try:
        db.flush()
        db.add(UserAuth(user_id=child.id, password_hash=hash_password(payload.password)))
        db.add(ParentChildLink(parent_user_id=current_user.id, child_user_id=child.id))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Child creation/linking failed (duplicate user or link)",
        )

    db.refresh(child)
    return child


@router.get("/parent/children", response_model=list[UserResponse])
def parent_list_children(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    children = (
        db.query(User)
        .join(ParentChildLink, ParentChildLink.child_user_id == User.id)
        .filter(ParentChildLink.parent_user_id == current_user.id)
        .order_by(User.id.asc())
        .all()
    )
    return children


@router.get("/parent/security", response_model=ParentSecurityResponse)
def get_parent_security(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    security = _get_or_create_parent_security(db, current_user.id)
    return {
        "has_pin": bool(security.pin_hash),
        "require_pin_for_reports": bool(security.require_pin_for_reports),
    }


@router.patch("/parent/security", response_model=ParentSecurityResponse)
def update_parent_security(
    payload: ParentSecurityUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    security = _get_or_create_parent_security(db, current_user.id)

    if payload.clear_pin:
        security.pin_hash = None
    elif payload.pin is not None:
        security.pin_hash = hash_password(payload.pin)

    if payload.require_pin_for_reports is not None:
        security.require_pin_for_reports = payload.require_pin_for_reports

    db.commit()
    db.refresh(security)

    return {
        "has_pin": bool(security.pin_hash),
        "require_pin_for_reports": bool(security.require_pin_for_reports),
    }


@router.post("/parent/security/verify")
def verify_parent_pin(
    payload: ParentPinVerifyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    security = _get_or_create_parent_security(db, current_user.id)
    if not security.pin_hash:
        return {"verified": True, "message": "No PIN configured"}
    if not verify_password(payload.pin, security.pin_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid parent PIN",
        )
    return {"verified": True}


@router.get(
    "/parent/children/{child_id}/monitor-settings",
    response_model=ParentMonitorSettingsResponse,
)
def get_parent_child_monitor_settings(
    child_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _ = _get_linked_child(db, current_user.id, child_id)
    settings = _get_or_create_monitor_settings(db, current_user.id, child_id)
    return settings


@router.patch(
    "/parent/children/{child_id}/monitor-settings",
    response_model=ParentMonitorSettingsResponse,
)
def update_parent_child_monitor_settings(
    child_id: int,
    payload: ParentMonitorSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _ = _get_linked_child(db, current_user.id, child_id)
    settings = _get_or_create_monitor_settings(db, current_user.id, child_id)
    if payload.min_streak is not None:
        settings.min_streak = payload.min_streak
    if payload.min_weekly_minutes is not None:
        settings.min_weekly_minutes = payload.min_weekly_minutes
    db.commit()
    db.refresh(settings)
    return settings


@router.get("/parent/children/{child_id}/dashboard", response_model=DashboardSummary)
def parent_child_dashboard(
    child_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    pin: str | None = None,
):
    _assert_parent_pin(db, current_user.id, pin)
    child = _get_linked_child(db, current_user.id, child_id)

    now = datetime.utcnow()
    today = now.date()
    week_ago = now - timedelta(days=7)

    sessions = (
        db.query(FocusSession, Mission)
        .join(Mission, FocusSession.mission_id == Mission.id)
        .filter(
            FocusSession.user_id == child_id,
            FocusSession.completed.is_(True),
            FocusSession.end_time.isnot(None),
        )
        .all()
    )

    minutes_today = sum(
        m.duration_minutes for s, m in sessions if s.end_time and s.end_time.date() == today
    )
    minutes_week = sum(
        m.duration_minutes for s, m in sessions if s.end_time and s.end_time >= week_ago
    )

    return {
        "xp": child.xp,
        "level": child.level,
        "streak": child.streak,
        "sessions_completed": len(sessions),
        "minutes_focused_today": minutes_today,
        "minutes_focused_week": minutes_week,
    }


@router.get("/parent/children/{child_id}/focus-history", response_model=list[FocusSessionHistoryItem])
def parent_child_focus_history(
    child_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    period: str = "7d",
    pin: str | None = None,
    limit: int = 10,
):
    _assert_parent_pin(db, current_user.id, pin)
    _ = _get_linked_child(db, current_user.id, child_id)

    limit = max(1, min(int(limit), 50))
    now = datetime.utcnow()
    period_start = _period_window_start(period, now)

    rows = (
        db.query(FocusSession, Mission, FocusSessionTelemetry)
        .join(Mission, FocusSession.mission_id == Mission.id)
        .outerjoin(FocusSessionTelemetry, FocusSessionTelemetry.session_id == FocusSession.id)
        .filter(
            FocusSession.user_id == child_id,
            FocusSession.completed.is_(True),
            FocusSession.end_time.isnot(None),
            FocusSession.end_time >= period_start,
        )
        .order_by(FocusSession.end_time.desc())
        .limit(limit)
        .all()
    )

    return [
        {
            "id": session.id,
            "mission_id": mission.id,
            "mission_title": mission.title,
            "duration_minutes": mission.duration_minutes,
            "reward_xp": mission.reward_xp,
            "start_time": session.start_time,
            "end_time": session.end_time,
            "completed": session.completed,
            "pause_count": int(telemetry.pause_count) if telemetry else 0,
            "distraction_count": int(telemetry.distraction_count) if telemetry else 0,
            "recovery_count": int(telemetry.recovery_count) if telemetry else 0,
            "planned_seconds": int(telemetry.planned_seconds) if telemetry else 0,
            "actual_seconds": int(telemetry.actual_seconds) if telemetry else 0,
            "completion_ratio": float(telemetry.completion_ratio) if telemetry else 0.0,
        }
        for session, mission, telemetry in rows
    ]
