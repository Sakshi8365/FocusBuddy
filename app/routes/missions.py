from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.models.mission import Mission
from app.models.user import User
from app.schemas.mission_schema import MissionCreate, MissionResponse

router = APIRouter()


@router.get("/missions", response_model=list[MissionResponse])
def list_missions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Safer default: show seeded missions (created_by=None) + user-created missions.
    return (
        db.query(Mission)
        .filter((Mission.created_by.is_(None)) | (Mission.created_by == current_user.id))
        .order_by(Mission.id.asc())
        .all()
    )


@router.post("/missions", response_model=MissionResponse)
def create_mission(
    mission: MissionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):

    new_mission = Mission(
        title=mission.title,
        description=mission.description,
        duration_minutes=mission.duration_minutes,
        reward_xp=mission.reward_xp,
        difficulty=mission.difficulty,
        created_by=current_user.id,
    )

    db.add(new_mission)
    db.commit()
    db.refresh(new_mission)

    return new_mission
