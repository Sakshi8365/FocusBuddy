from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.models.focus_session import FocusSession
from app.models.focus_session_telemetry import FocusSessionTelemetry
from app.models.mission import Mission
from app.models.user import User
from app.schemas.focus_schema import (
    DashboardSummary,
    FocusComplete,
    FocusSessionHistoryItem,
    FocusStart,
)

router = APIRouter()

BOSS_MISSION_MINUTES = 50
BOSS_BONUS_MIN_XP = 15


def _build_completion_ratio(planned_seconds: int, actual_seconds: int) -> float:
    if planned_seconds <= 0:
        return 0.0
    return round(max(0.0, min(2.0, actual_seconds / planned_seconds)), 3)


@router.post("/focus/start")
def start_focus(
    data: FocusStart,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):

    mission = db.query(Mission).filter(Mission.id == data.mission_id).first()
    if not mission:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mission not found")

    session = FocusSession(user_id=current_user.id, mission_id=mission.id)

    db.add(session)
    db.commit()
    db.refresh(session)

    telemetry = FocusSessionTelemetry(
        session_id=session.id,
        user_id=current_user.id,
        planned_seconds=max(0, int(mission.duration_minutes or 0) * 60),
    )
    db.add(telemetry)
    db.commit()

    return {"message": "Focus session started", "session_id": session.id}


@router.post("/focus/complete")
def complete_focus(
    data: FocusComplete,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):

    session = db.query(FocusSession).filter(FocusSession.id == data.session_id).first()
    if not session or session.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    if session.completed:
        return {"message": "Focus session already completed"}

    now = datetime.utcnow()
    today = now.date()

    last_completed = (
        db.query(FocusSession)
        .filter(
            FocusSession.user_id == current_user.id,
            FocusSession.completed.is_(True),
            FocusSession.end_time.isnot(None),
        )
        .order_by(FocusSession.end_time.desc())
        .first()
    )

    last_date = last_completed.end_time.date() if last_completed and last_completed.end_time else None

    mission = db.query(Mission).filter(Mission.id == session.mission_id).first()
    reward_xp = int(mission.reward_xp) if mission and mission.reward_xp is not None else 0
    mission_minutes = int(mission.duration_minutes) if mission and mission.duration_minutes else 0
    boss_mission = mission_minutes >= BOSS_MISSION_MINUTES
    bonus_xp = max(BOSS_BONUS_MIN_XP, reward_xp // 2) if boss_mission else 0
    total_reward_xp = reward_xp + bonus_xp

    session.completed = True
    session.end_time = now

    telemetry = (
        db.query(FocusSessionTelemetry)
        .filter(FocusSessionTelemetry.session_id == session.id)
        .first()
    )
    if not telemetry:
        telemetry = FocusSessionTelemetry(session_id=session.id, user_id=current_user.id)
        db.add(telemetry)

    planned_seconds = max(int(data.planned_seconds or 0), int(mission_minutes * 60))
    actual_seconds = int(data.actual_seconds or 0)
    if actual_seconds <= 0:
        actual_seconds = planned_seconds

    telemetry.pause_count = int(data.pause_count or 0)
    telemetry.distraction_count = int(data.distraction_count or 0)
    telemetry.recovery_count = int(data.recovery_count or 0)
    telemetry.planned_seconds = planned_seconds
    telemetry.actual_seconds = actual_seconds
    telemetry.reminder_opt_in = bool(data.reminder_opt_in)
    telemetry.completion_ratio = _build_completion_ratio(planned_seconds, actual_seconds)

    current_user.xp = int(current_user.xp or 0) + total_reward_xp
    current_user.level = (current_user.xp // 100) + 1

    if last_date is None:
        current_user.streak = 1
    elif last_date == today:
        current_user.streak = max(int(current_user.streak or 0), 1)
    elif last_date == (today - timedelta(days=1)):
        current_user.streak = int(current_user.streak or 0) + 1
    else:
        current_user.streak = 1

    db.commit()

    return {
        "message": "Focus session completed",
        "reward_xp": reward_xp,
        "bonus_xp": bonus_xp,
        "total_reward_xp": total_reward_xp,
        "boss_mission": boss_mission,
        "xp": current_user.xp,
        "level": current_user.level,
        "streak": current_user.streak,
        "telemetry": {
            "pause_count": telemetry.pause_count,
            "distraction_count": telemetry.distraction_count,
            "recovery_count": telemetry.recovery_count,
            "planned_seconds": telemetry.planned_seconds,
            "actual_seconds": telemetry.actual_seconds,
            "completion_ratio": telemetry.completion_ratio,
            "reminder_opt_in": telemetry.reminder_opt_in,
        },
    }


@router.get("/focus/history", response_model=list[FocusSessionHistoryItem])
def focus_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    limit: int = 50,
):
    limit = max(1, min(int(limit), 200))

    rows = (
        db.query(FocusSession, Mission, FocusSessionTelemetry)
        .join(Mission, FocusSession.mission_id == Mission.id)
        .outerjoin(FocusSessionTelemetry, FocusSessionTelemetry.session_id == FocusSession.id)
        .filter(FocusSession.user_id == current_user.id)
        .order_by(FocusSession.start_time.desc())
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


@router.get("/dashboard/summary", response_model=DashboardSummary)
def dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.utcnow()
    today = now.date()
    week_ago = now - timedelta(days=7)

    sessions = (
        db.query(FocusSession, Mission)
        .join(Mission, FocusSession.mission_id == Mission.id)
        .filter(
            FocusSession.user_id == current_user.id,
            FocusSession.completed.is_(True),
            FocusSession.end_time.isnot(None),
        )
        .all()
    )

    minutes_today = sum(
        mission.duration_minutes
        for session, mission in sessions
        if session.end_time and session.end_time.date() == today
    )
    minutes_week = sum(
        mission.duration_minutes
        for session, mission in sessions
        if session.end_time and session.end_time >= week_ago
    )

    return {
        "xp": current_user.xp,
        "level": current_user.level,
        "streak": current_user.streak,
        "sessions_completed": len(sessions),
        "minutes_focused_today": minutes_today,
        "minutes_focused_week": minutes_week,
    }
