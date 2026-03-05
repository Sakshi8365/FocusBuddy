from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.database import Base, engine
from app.database import SessionLocal
from app.models import (
    focus_session,
    focus_session_telemetry,
    mission,
    parent_link,
    parent_monitor_settings,
    parent_security,
    recovery_code,
    user,
    user_auth,
    user_privacy,
    user_settings,
)
from app.models.mission import Mission
from app.routes import focus, missions, users

app = FastAPI()

# Development-friendly CORS so the frontend can call the API even if opened
# from a different origin (e.g., file:// or a different dev server).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

Base.metadata.create_all(bind=engine)

# Touch imports so model modules are kept “used” (and tables exist).
_ = (
    focus_session,
    focus_session_telemetry,
    mission,
    parent_link,
    parent_monitor_settings,
    parent_security,
    recovery_code,
    user,
    user_auth,
    user_privacy,
    user_settings,
)


def _seed_missions() -> None:
    db = SessionLocal()
    try:
        seed_defs = [
            {
                "title": "Starter Pomodoro",
                "description": "A classic 25-minute focus session.",
                "duration_minutes": 25,
                "reward_xp": 10,
                "difficulty": "easy",
            },
            {
                "title": "Deep Work Sprint",
                "description": "A longer, distraction-free sprint.",
                "duration_minutes": 50,
                "reward_xp": 25,
                "difficulty": "medium",
            },
            {
                "title": "Quick Win",
                "description": "A short burst to build momentum.",
                "duration_minutes": 10,
                "reward_xp": 5,
                "difficulty": "easy",
            },
            {
                "title": "Citadel Boss Run",
                "description": "A high-stakes 60-minute boss mission.",
                "duration_minutes": 60,
                "reward_xp": 40,
                "difficulty": "hard",
            },
        ]

        existing_seed_titles = {
            m.title
            for m in db.query(Mission)
            .filter(Mission.created_by.is_(None))
            .all()
            if m.title
        }

        to_add = [
            Mission(created_by=None, **d)
            for d in seed_defs
            if d["title"] not in existing_seed_titles
        ]

        if not to_add:
            return

        db.add_all(to_add)
        db.commit()
    finally:
        db.close()


_seed_missions()

app.include_router(users.router)
app.include_router(missions.router)
app.include_router(focus.router)

frontend_dir = Path(__file__).parent / "frontend"
app.mount("/frontend", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")


@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse(url="/frontend/")


@app.get("/api/health")
def api_health():
    return {"message": "FocusQuest API running"}
