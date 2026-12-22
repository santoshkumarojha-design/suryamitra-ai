import logging
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, StringConstraints
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError

from app import models
from app.api.deps import DB, AdminUser, CurrentUser, check_building, session_claims
from app.core import security
from app.core.config import get_settings

log = logging.getLogger(__name__)
router = APIRouter(tags=["accounts"])
Password = Annotated[str, Field(min_length=10, max_length=128)]
Text80 = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class ProfileIn(BaseModel):
    full_name: Name
    phone: Annotated[str, StringConstraints(pattern=r"^[0-9+ ()-]{0,20}$")] | None = None
    city: Text80 | None = None
    state: Text80 | None = None


class SettingsIn(BaseModel):
    tariff_per_kwh: float | None = Field(None, gt=0, le=100)
    export_credit_per_kwh: float | None = Field(None, ge=0, le=100)
    grid_emission_kg_per_kwh: float | None = Field(None, ge=0, le=3)
    default_building_id: int | None = None
    reduce_motion: bool = False


class RegisterIn(BaseModel):
    full_name: Name
    email: EmailStr
    password: Password


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    token: str = Field(max_length=100)
    password: Password


class ChangePasswordIn(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: Password


def user_out(u: models.User) -> dict:
    p = u.profile
    return {
        "id": u.id, "email": u.email, "role": u.role, "created_at": u.created_at,
        "full_name": p.full_name, "phone": p.phone, "city": p.city, "state": p.state,
    }


def start_session(response: Response, user: models.User) -> None:
    s = get_settings()
    response.set_cookie(
        security.COOKIE, security.create_token(user.id, user.token_version), max_age=s.jwt_expire_minutes * 60,
        httponly=True, secure=s.is_production, samesite="lax", path="/api",
    )


def by_email(db: DB, email: str) -> models.User | None:
    return db.scalar(select(models.User).where(models.User.email == email.lower()))


@router.post("/auth/register", status_code=201)
def register(body: RegisterIn, request: Request, response: Response, db: DB) -> dict:
    security.auth_limiter.check(f"register:{security.client_ip(request)}")
    user = models.User(
        email=body.email.lower(),
        password_hash=security.hash_password(body.password),
        profile=models.UserProfile(full_name=body.full_name),
        settings=models.UserSettings(),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists. Sign in instead.") from e
    start_session(response, user)
    return user_out(user)


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: DB) -> dict:
    security.auth_limiter.check(f"login:{security.client_ip(request)}:{body.email.lower()}")
    security.account_limiter.check(body.email.lower())
    user = by_email(db, body.email)
    if not security.verify_password(body.password, user.password_hash if user else None) or not user or not user.is_active:
        raise HTTPException(401, "The email or password is incorrect.")
    db.execute(delete(models.RevokedToken).where(models.RevokedToken.expires_at < security.utcnow()))
    db.commit()
    start_session(response, user)
    return user_out(user)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: DB) -> None:
    claims = session_claims(request)
    if claims and not db.get(models.RevokedToken, claims["jti"]):
        expires = datetime.fromtimestamp(claims["exp"], UTC).replace(tzinfo=None)
        db.add(models.RevokedToken(jti=claims["jti"], expires_at=expires))
        db.commit()
    response.delete_cookie(security.COOKIE, path="/api")


@router.get("/auth/me")
def me(user: CurrentUser) -> dict:
    return user_out(user)


@router.post("/auth/change-password", status_code=204)
def change_password(body: ChangePasswordIn, user: CurrentUser, response: Response, db: DB) -> None:
    security.auth_limiter.check(f"change:{user.id}")
    if not security.verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "The current password is incorrect.")
    user.password_hash = security.hash_password(body.new_password)
    user.token_version += 1  # signs out every other device
    db.commit()
    start_session(response, user)


@router.post("/auth/forgot-password", status_code=202)
def forgot_password(body: ForgotIn, request: Request, db: DB) -> dict:
    security.auth_limiter.check(f"forgot:{security.client_ip(request)}")
    user = by_email(db, body.email)
    if user and user.is_active:
        token = secrets.token_urlsafe(32)
        db.add(models.PasswordResetToken(
            user_id=user.id, token_hash=security.digest(token), expires_at=security.utcnow() + timedelta(minutes=30)))
        db.commit()
        deliver_reset_link(token)
    return {"message": "If an account uses this email, a reset link has been created. It works for 30 minutes."}


def deliver_reset_link(token: str) -> None:
    """Connect an email provider here. Until then the link is only written to the local development log."""
    s = get_settings()
    if s.is_production:
        log.error("A password reset was requested, but no email provider is configured.")
    else:
        log.warning("DEVELOPMENT ONLY password reset link: %s/reset-password#token=%s", s.frontend_url, token)


@router.post("/auth/reset-password", status_code=204)
def reset_password(body: ResetIn, request: Request, db: DB) -> None:
    security.auth_limiter.check(f"reset:{security.client_ip(request)}")
    T = models.PasswordResetToken
    row = db.scalar(select(T).where(T.token_hash == security.digest(body.token)).with_for_update())
    if not row or row.used_at or row.expires_at < security.utcnow():
        raise HTTPException(400, "This reset link has expired or was already used. Request a new one.")
    user = db.get_one(models.User, row.user_id)
    user.password_hash = security.hash_password(body.password)
    user.token_version += 1
    # One reset ends every other link that was sent.
    db.execute(update(T).where(T.user_id == user.id, T.used_at.is_(None)).values(used_at=security.utcnow()))
    db.commit()


@router.put("/profile")
def update_profile(body: ProfileIn, user: CurrentUser, db: DB) -> dict:
    for k, v in body.model_dump().items():
        setattr(user.profile, k, v)
    db.commit()
    return user_out(user)


@router.get("/settings")
def get_user_settings(user: CurrentUser) -> dict:
    return {k: getattr(user.settings, k) for k in SettingsIn.model_fields}


@router.put("/settings")
def update_settings(body: SettingsIn, user: CurrentUser, db: DB) -> dict:
    check_building(db, body.default_building_id, user)
    for k, v in body.model_dump().items():
        setattr(user.settings, k, v)
    db.commit()
    return body.model_dump()


# ---------------------------------------------------------------- administration


class UserPatch(BaseModel):
    role: Literal["user", "admin"] | None = None
    is_active: bool | None = None


@router.get("/admin/users")
def list_users(_: AdminUser, db: DB, limit: int = 100, offset: int = 0) -> dict:
    q = select(models.User).order_by(models.User.id).limit(min(max(limit, 1), 200)).offset(max(offset, 0))
    items = [{**user_out(u), "is_active": u.is_active} for u in db.scalars(q)]
    return {"items": items, "total": db.scalar(select(func.count(models.User.id)))}


@router.patch("/admin/users/{user_id}")
def patch_user(user_id: int, body: UserPatch, admin: AdminUser, db: DB) -> dict:
    if user_id == admin.id:
        raise HTTPException(400, "You cannot change your own role or access.")
    user = db.get(models.User, user_id)
    if not user:
        raise HTTPException(404, "Not found.")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(user, k, v)
    user.token_version += 1
    db.commit()
    return {**user_out(user), "is_active": user.is_active}
