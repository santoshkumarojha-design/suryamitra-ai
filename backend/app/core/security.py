import hashlib
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import HTTPException, Request

from app.core.config import get_settings

COOKIE = "suryamitra_session"
ALGORITHM = "HS256"
_hasher = PasswordHasher()
# Verified against when an account does not exist, so response time does not reveal it.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def utcnow() -> datetime:
    """Naive UTC, which is what MySQL DATETIME columns store."""
    return datetime.now(UTC).replace(tzinfo=None)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, hashed: str | None) -> bool:
    try:
        return _hasher.verify(hashed or _DUMMY_HASH, password) and hashed is not None
    except (VerificationError, InvalidHashError):
        return False


def create_token(user_id: int, token_version: int) -> str:
    s = get_settings()
    now = datetime.now(UTC)
    claims = {
        "sub": str(user_id),
        "ver": token_version,
        "jti": secrets.token_hex(16),
        "iat": now,
        "exp": now + timedelta(minutes=s.jwt_expire_minutes),
    }
    return jwt.encode(claims, s.jwt_secret.get_secret_value(), algorithm=ALGORITHM)


def decode_token(token: str) -> dict | None:
    try:
        return jwt.decode(
            token,
            get_settings().jwt_secret.get_secret_value(),
            algorithms=[ALGORITHM],
            options={"require": ["exp", "sub", "jti", "ver"]},
        )
    except jwt.PyJWTError:
        return None


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class RateLimiter:
    """Sliding-window limiter in process memory. Use a shared limiter if you run several workers."""

    def __init__(self, limit: int, window: int):
        self.limit, self.window = limit, window
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._hits) > 10_000:
                live = {k: v for k, v in self._hits.items() if v and v[-1] > now - self.window}
                self._hits = defaultdict(deque, live)
            q = self._hits[key]
            while q and q[0] <= now - self.window:
                q.popleft()
            if len(q) >= self.limit:
                raise HTTPException(429, "Too many attempts. Wait a few minutes and try again.")
            q.append(now)

    def reset(self) -> None:
        self._hits.clear()


auth_limiter = RateLimiter(10, 300)
account_limiter = RateLimiter(50, 900)  # per account, whatever address the attempts come from
ml_limiter = RateLimiter(60, 60)
simulation_limiter = RateLimiter(300, 60)
contact_limiter = RateLimiter(5, 3600)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"
