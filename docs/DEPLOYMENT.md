# Deployment

Nothing has been deployed, and Docker was not installed on the development computer. The files below have been checked for syntax but never run.

## Docker on one computer

Docker Compose runs the website and API, and uses the MySQL server already on the computer.

```powershell
docker compose build
```

```powershell
docker compose run --rm api alembic upgrade head
```

```powershell
docker compose up -d
```

Open http://localhost:8080.

If the database refuses the connection, read the address in the error message. MySQL may see the container under an address other than `localhost`, and `suryamitra_app` is allowed only from this computer. Ask your database administrator to add the user for that address. Do not open port 3306 to the internet.

## Hosted: Vercel, Render and MySQL

Render and most hosted MySQL plans cost money. Visitors use only the Vercel address, which forwards `/api` to Render, so the session cookie stays on one site.

1. **Code.** Put this folder in a private Git repository. Check that `backend/.env` and `backend/private_uploads` are not in it.
2. **MySQL.** Create a MySQL 8 database named `gov_project` and a user with rights on that schema only. Require TLS, allow only Render's outgoing addresses, and turn on backups.
3. **API on Render.** Create a Blueprint from [render.yaml](../render.yaml) and fill in the values it asks for. Add the database's CA certificate as a Secret File named `db-ca.pem`. Set `FRONTEND_URL` and `CORS_ORIGINS` to the Vercel address. Migrations run before each release.
4. **Website on Vercel.** Replace `YOUR-BACKEND.onrender.com` in [vercel.json](../frontend/vercel.json) with the Render address. Import the repository with `frontend` as the root folder.

### Check after deploying

- `/api/health` and `/api/health/db` on the Vercel address both return `ok`.
- Register, sign out and sign in.
- Upload a photo and a large GLB file. This checks that the API can write to the disk and that no proxy limits the size.
- Redeploy the API. The photo should still be there.
- Open the 3D studio with the browser console open. There should be no blocked resources.

### Before real users

- Connect an email provider in `deliver_reset_link` (`backend/app/api/auth.py`). In production, reset requests currently send nothing.
- Keep one API process, or move the rate limits to Redis. A visitor can fake the address used for per-address limits by calling Render directly. Sign-in also has a limit for each account.
- Write a privacy notice and terms. The site has neither, and it stores home locations and photos.
- Decide who reads contact messages. They are saved in the `contact_messages` table, and nothing sends or displays them.
- Back up both the database and the upload disk.
- Photo to 3D jobs will not run on this setup. See the README.
