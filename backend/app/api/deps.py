from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app import models
from app.core.db import get_db
from app.core.security import COOKIE, decode_token

DB = Annotated[Session, Depends(get_db)]


def session_claims(request: Request) -> dict | None:
    header = request.headers.get("authorization", "")
    token = header[7:] if header.lower().startswith("bearer ") else request.cookies.get(COOKIE)
    return decode_token(token) if token else None


def optional_user(request: Request, db: DB) -> models.User | None:
    claims = session_claims(request)
    if not claims:
        return None
    user = db.get(models.User, int(claims["sub"]))
    if not user or not user.is_active or user.token_version != claims["ver"]:
        return None
    if db.get(models.RevokedToken, claims["jti"]):
        return None
    return user


def current_user(user: Annotated[models.User | None, Depends(optional_user)]) -> models.User:
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


def admin_user(user: Annotated[models.User, Depends(current_user)]) -> models.User:
    if user.role != "admin":
        raise HTTPException(403, "This needs an administrator account.")
    return user


CurrentUser = Annotated[models.User, Depends(current_user)]
OptionalUser = Annotated[models.User | None, Depends(optional_user)]
AdminUser = Annotated[models.User, Depends(admin_user)]


def owned[T](db: Session, model: type[T], item_id: int, user: models.User) -> T:
    """Load a private row, or 404. Someone else's row looks exactly like a missing one."""
    item: Any = db.get(model, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(404, "Not found.")
    return item


def check_building(db: Session, building_id: int | None, user: models.User) -> None:
    if building_id is not None:
        owned(db, models.Building, building_id, user)
