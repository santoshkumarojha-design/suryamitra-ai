# SURYAMITRA AI

Rooftop solar planning, simulation and energy tracking for Indian homes: a React website, a FastAPI backend, a MySQL database and a trained CatBoost model.

- [Models: what is real, what is a demo, how to replace one](docs/MODELS.md)
- [Deployment: Docker, Vercel and Render](docs/DEPLOYMENT.md)

## What is real and what is simulated

| Part | Status |
|---|---|
| Generation prediction | The supplied CatBoost model, unchanged. Its inputs must already be engineered (see the models page). |
| Weather | Live from Open-Meteo. If it fails, the site says so. |
| Sun position, daily output, layouts, savings | Calculations with stated assumptions, labelled as simulated or estimated. |
| Roof detection, solar health | Demo formulas, not trained AI. They work only when simulation mode is on. |
| Photo to 3D | Photos are checked. Building a model needs COLMAP or Meshroom, Blender and Redis. Without them, upload a GLB file. |

## Run it on Windows

You need Python 3.12, Node.js 22 and MySQL Server 8 with a schema named `gov_project`.

**First time**, in PowerShell from this folder:

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt -r requirements.txt
.venv\Scripts\python scripts\setup_database.py
.venv\Scripts\python -m alembic upgrade head
cd ..\frontend
npm ci
```

`setup_database.py` asks for a MySQL administrator login, which it never stores. After you type `yes`, it creates `suryamitra_app` with rights on `gov_project` only, and writes `backend/.env`. To do it by hand, use [create_app_user.sql](backend/sql/create_app_user.sql) and copy `.env.example` to `.env`.

**Every time**, in two terminals:

```powershell
cd backend; .venv\Scripts\python -m uvicorn app.main:app --port 8000
```

```powershell
cd frontend; npm run dev
```

Open http://localhost:5173. API documentation is at http://localhost:8000/api/docs (development only).

**Password reset:** no email provider is connected. In development the link appears in the backend's terminal. To send real email, complete `deliver_reset_link` in `backend/app/api/auth.py`.

**Administrator:** register normally, then run `.venv\Scripts\python scripts\make_admin.py you@example.com` in `backend`. There is no administrator page yet: the role opens the `/api/admin/users` and `/api/ml/models/sync` routes only.

## Check it

In `backend`:

```powershell
.venv\Scripts\python -m pytest -q
.venv\Scripts\python scripts\check_mysql.py
.venv\Scripts\python -m ruff check .
.venv\Scripts\python -m pyright app
```

`pytest` uses a temporary database. `check_mysql.py` uses the real one, and removes the accounts it creates.

In `frontend`, `npm run build` checks types and builds the site. `npm run preview` then serves it at http://localhost:4173 with the production security policy.

## Photo to 3D jobs

Set `REDIS_URL` and the tool paths in `backend/.env`, then run a worker on the same computer as the API:

```powershell
cd backend; .venv\Scripts\python -m celery -A app.worker worker --loglevel=info --pool=solo
```

The API looks for the tools on its own machine, so the API and worker must share that machine and its upload folder. COLMAP's dense step needs an NVIDIA GPU. A person must review each result before the studio uses it. This path has not been run end to end.

## Layout

| Folder | Contents |
|---|---|
| `backend/app/api` | Routes, with ownership checks |
| `backend/app/services` | Solar, energy, weather, files and reconstruction |
| `backend/app/ml` | Model registry and one folder for each model |
| `backend/alembic` | Database migrations |
| `backend/private_uploads` | Private photos and 3D files, never committed |
| `frontend/src/pages` | Public pages and the dashboard |
| `frontend/src/three` | 3D house and scene |

## Security notes

- Sessions are httpOnly cookies. Changes also need an `X-Requested-With` header, which blocks forged cross-site requests.
- Private rows and files are checked against the signed-in account; another person's item returns 404. Private responses are not cached by the browser.
- Model files load only if their checksum matches the registered one.
- Rate limits are in memory, so run one API process or move them to Redis first.
- `pip-audit` reports CVE-2026-137940 in Pillow 13.0.0, with no fixed release as of 22 December 2026. It affects `ImageMath`, which this app does not use. Update Pillow when a fix appears.
