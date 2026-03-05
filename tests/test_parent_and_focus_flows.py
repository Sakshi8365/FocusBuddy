from __future__ import annotations

import unittest
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models.focus_session import FocusSession
from app.models.focus_session_telemetry import FocusSessionTelemetry
from app.models.mission import Mission
from app.models.parent_link import ParentChildLink
from app.models.user import User
from app.routes.focus import complete_focus
from app.routes.users import parent_child_focus_history
from app.schemas.focus_schema import FocusComplete


class ParentAndFocusFlowTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        TestingSessionLocal = sessionmaker(bind=engine)
        Base.metadata.create_all(bind=engine)
        self.db = TestingSessionLocal()

    def tearDown(self):
        self.db.close()

    def _seed_parent_child(self):
        parent = User(username="parent_test", email="parent@example.com")
        child = User(username="child_test", email="child@example.com")
        mission = Mission(
            title="Test Mission",
            description="desc",
            duration_minutes=25,
            reward_xp=10,
            difficulty="easy",
            created_by=None,
        )
        self.db.add_all([parent, child, mission])
        self.db.commit()
        self.db.refresh(parent)
        self.db.refresh(child)
        self.db.refresh(mission)

        link = ParentChildLink(parent_user_id=parent.id, child_user_id=child.id)
        self.db.add(link)
        self.db.commit()
        return parent, child, mission

    def test_parent_focus_history_period_filter_today(self):
        parent, child, mission = self._seed_parent_child()

        now = datetime.utcnow()
        recent = FocusSession(
            user_id=child.id,
            mission_id=mission.id,
            start_time=now - timedelta(minutes=30),
            end_time=now - timedelta(minutes=5),
            completed=True,
        )
        old = FocusSession(
            user_id=child.id,
            mission_id=mission.id,
            start_time=now - timedelta(days=12),
            end_time=now - timedelta(days=10),
            completed=True,
        )
        self.db.add_all([recent, old])
        self.db.commit()

        items = parent_child_focus_history(
            child_id=child.id,
            current_user=parent,
            db=self.db,
            period="today",
            pin=None,
            limit=20,
        )

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["id"], recent.id)

    def test_parent_focus_history_invalid_period_raises(self):
        parent, child, _ = self._seed_parent_child()

        with self.assertRaises(HTTPException) as ex:
            parent_child_focus_history(
                child_id=child.id,
                current_user=parent,
                db=self.db,
                period="90d",
                pin=None,
                limit=10,
            )

        self.assertEqual(ex.exception.status_code, 400)

    def test_complete_focus_persists_telemetry(self):
        user = User(username="focus_user", email="focus@example.com")
        mission = Mission(
            title="Telemetry Mission",
            description="desc",
            duration_minutes=25,
            reward_xp=12,
            difficulty="easy",
            created_by=None,
        )
        self.db.add_all([user, mission])
        self.db.commit()
        self.db.refresh(user)
        self.db.refresh(mission)

        session = FocusSession(user_id=user.id, mission_id=mission.id, completed=False)
        self.db.add(session)
        self.db.commit()
        self.db.refresh(session)

        result = complete_focus(
            data=FocusComplete(
                session_id=session.id,
                pause_count=3,
                distraction_count=5,
                recovery_count=2,
                planned_seconds=1500,
                actual_seconds=1650,
                reminder_opt_in=True,
            ),
            current_user=user,
            db=self.db,
        )

        telemetry = (
            self.db.query(FocusSessionTelemetry)
            .filter(FocusSessionTelemetry.session_id == session.id)
            .first()
        )
        self.assertIsNotNone(telemetry)
        self.assertEqual(telemetry.pause_count, 3)
        self.assertEqual(telemetry.distraction_count, 5)
        self.assertEqual(telemetry.recovery_count, 2)
        self.assertEqual(telemetry.planned_seconds, 1500)
        self.assertEqual(telemetry.actual_seconds, 1650)
        self.assertTrue(telemetry.reminder_opt_in)
        self.assertAlmostEqual(telemetry.completion_ratio, 1.1, places=3)
        self.assertEqual(result["telemetry"]["pause_count"], 3)


if __name__ == "__main__":
    unittest.main()
