# Focus Buddy

Focus Buddy is an ADHD-focused, gamified productivity web app built with FastAPI.  
It combines mission-based focus sessions, ADHD support tools, and parent supervision features with PIN-protected reporting.

## Features

- Mission-based focus system (`easy`, `medium`, `hard`, plus boss runs)
- ADHD support tools:
  - One Tiny Win intent capture
  - Distraction capture list
  - Pause/resume with 30-second re-entry reset
  - Gentle nudges and optional browser reminders
  - Session recovery after interruption
- Gamification:
  - XP, level, streaks
  - Boss mission bonus XP logic
- Parent supervision:
  - Parent-child linking
  - Child report filters (`today`, `7d`, `30d`)
  - At-risk badges based on streak and weekly focus thresholds
  - Per-child threshold configuration
  - Optional parent PIN protection for reports
- Privacy and safety:
  - Configurable data retention window
  - Manual purge of old focus sessions
  - Account recovery (dev flow with recovery code)

## Tech Stack

- Backend: FastAPI, SQLAlchemy, Pydantic
- Database: SQLite (`focusquest.db`)
- Frontend: HTML/CSS/Vanilla JavaScript
- Auth/Security: JWT (`python-jose`), password hashing (`passlib`)

## Project Structure

```text
app/
  frontend/          # static UI pages + JS + CSS
  models/            # SQLAlchemy models
  routes/            # API routers (users, missions, focus)
  schemas/           # request/response models
  main.py            # FastAPI app entry point
tests/
  test_parent_and_focus_flows.py
```

## Local Setup

1. Create and activate a virtual environment.
2. Install dependencies:

```bash
pip install fastapi uvicorn sqlalchemy pydantic python-jose passlib
```

3. Run the app:

```bash
uvicorn app.main:app --reload
```

4. Open:

- App: `http://127.0.0.1:8000/frontend/`
- Health check: `http://127.0.0.1:8000/api/health`

## Run Tests

```bash
python -m unittest tests/test_parent_and_focus_flows.py -v
```

## Key API Endpoints

### Auth

- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/recover/request`
- `POST /auth/recover/confirm`

### Focus

- `POST /focus/start`
- `POST /focus/complete`
- `GET /focus/history`
- `GET /dashboard/summary`

### Parent Supervision

- `POST /parent/children`
- `GET /parent/children`
- `GET /parent/children/{child_id}/dashboard`
- `GET /parent/children/{child_id}/focus-history`
- `GET /parent/security`
- `PATCH /parent/security`
- `POST /parent/security/verify`
- `GET /parent/children/{child_id}/monitor-settings`
- `PATCH /parent/children/{child_id}/monitor-settings`

### Privacy

- `GET /me/privacy`
- `PATCH /me/privacy`
- `POST /me/privacy/purge`

## Notes

- This project currently uses SQLite for simplicity.
- Recovery endpoint returns a dev recovery code in response for local development.
- For production, use environment secrets, remove dev recovery exposure, and use proper migrations.
