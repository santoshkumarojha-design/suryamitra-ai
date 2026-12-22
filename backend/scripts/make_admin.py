"""Give an existing account the administrator role: python scripts/make_admin.py someone@example.com"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sqlalchemy import update  # noqa: E402

from app.core.db import session_factory  # noqa: E402
from app.models import User  # noqa: E402

if len(sys.argv) != 2:
    sys.exit(__doc__)
with session_factory()() as db:
    n = db.execute(update(User).where(User.email == sys.argv[1].lower()).values(role="admin")).rowcount  # type: ignore[attr-defined]
    db.commit()
print("Done." if n else "No account uses that email.")
