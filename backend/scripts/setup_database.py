"""One-time local database setup. Run it yourself, in your own terminal, from the backend folder:

    .venv/Scripts/python scripts/setup_database.py

It asks for a MySQL administrator login (never stored or printed), then, after you type "yes":
  * creates the user suryamitra_app for this computer only, with a random password
  * grants it privileges on the gov_project schema only
  * writes the connection details and a random JWT secret to backend/.env
It never drops or alters tables, and stops if the schema is missing or the user already exists.
"""
import getpass
import re
import secrets
import sys
from pathlib import Path

import pymysql

ENV = Path(__file__).resolve().parents[1] / ".env"
SCHEMA, APP_USER = "gov_project", "suryamitra_app"
PRIVILEGES = "SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP"


def write_env(values: dict[str, str]) -> None:
    text = (ENV if ENV.exists() else ENV.with_name(".env.example")).read_text(encoding="utf-8")
    for key, value in values.items():
        line = f"{key}={value}"
        text, n = re.subn(rf"(?m)^{key}=.*$", lambda _, line=line: line, text)
        if not n:
            text += f"\n{line}\n"
    ENV.write_text(text, encoding="utf-8")


def main() -> int:
    admin = input("MySQL administrator user [root]: ").strip() or "root"
    password = getpass.getpass(f"Password for {admin} (hidden while you type): ")
    try:
        conn = pymysql.connect(host="127.0.0.1", port=3306, user=admin, password=password, connect_timeout=5)
    except pymysql.MySQLError as e:
        print("Could not connect:", e.args[-1])
        return 1
    with conn, conn.cursor() as cur:

        def rows(sql: str, *args: str) -> list[str]:
            cur.execute(sql, args)
            return [str(r[0]) for r in cur.fetchall()]

        if not rows("SELECT schema_name FROM information_schema.schemata WHERE schema_name=%s", SCHEMA):
            print(f"Schema {SCHEMA} does not exist. Create it in MySQL Workbench first.")
            return 1
        tables = rows("SELECT table_name FROM information_schema.tables WHERE table_schema=%s", SCHEMA)
        print("Existing tables in gov_project:", ", ".join(tables) or "(none)")
        if rows("SELECT user FROM mysql.user WHERE user=%s", APP_USER):
            print(f"User {APP_USER} already exists. Put its password in backend/.env as DB_PASSWORD.")
            return 1
        print(f"\nThis will create {APP_USER} (this computer only) and grant, on {SCHEMA} only:\n  {PRIVILEGES}")
        print("(DROP is needed only for Alembic downgrades and index changes.)")
        if input("Type yes to continue: ").strip().lower() != "yes":
            print("Nothing was changed.")
            return 1
        app_password = secrets.token_urlsafe(24)
        for host in ("localhost", "127.0.0.1"):
            cur.execute(f"CREATE USER '{APP_USER}'@'{host}' IDENTIFIED BY %s", (app_password,))
            cur.execute(f"GRANT {PRIVILEGES} ON `{SCHEMA}`.* TO '{APP_USER}'@'{host}'")
    env = {
        "DB_HOST": "127.0.0.1",
        "DB_PORT": "3306",
        "DB_NAME": SCHEMA,
        "DB_USER": APP_USER,
        "DB_PASSWORD": app_password,
    }
    if not ENV.exists() or "JWT_SECRET=replace_" in ENV.read_text(encoding="utf-8"):
        env["JWT_SECRET"] = secrets.token_urlsafe(48)
    write_env(env)
    print("Done. Connection details saved to backend/.env")
    return 0


if __name__ == "__main__":
    sys.exit(main())
