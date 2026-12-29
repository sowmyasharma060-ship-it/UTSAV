"""Role-based authentication, password hashing (scrypt), and signed session cookies."""

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
import uuid
from contextlib import contextmanager
from typing import Literal

import psycopg
from fastapi import APIRouter, Cookie, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from psycopg.types.json import Jsonb

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["authentication"])

SESSION_COOKIE_NAME = "utsav_session"
SESSION_TTL_SECONDS = 60 * 60 * 24  # 24 hours
_FALLBACK_DEV_SECRET = secrets.token_bytes(32)
_REVOKED_TOKEN_IDS: set[str] = set()


def _session_secret() -> bytes:
    if os.environ.get("AUTH_SESSION_SECRET", "").startswith("REPLACE_"):
        raise RuntimeError("Set a real AUTH_SESSION_SECRET (>=32 chars) in .env before serving traffic.")
    configured = (
        os.environ.get("AUTH_SESSION_SECRET", "")
        or os.environ.get("NOC_SIGNING_SECRET", "")
    )
    if len(configured) >= 32:
        return configured.encode("utf-8")
    logger.warning("AUTH_SESSION_SECRET is missing or short; using an ephemeral dev secret (sessions reset on restart).")
    return _FALLBACK_DEV_SECRET


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt${base64.b64encode(salt).decode('ascii')}${base64.b64encode(digest).decode('ascii')}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_b64, digest_b64 = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(digest_b64.encode("ascii"))
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=len(expected))
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode((encoded + padding).encode("ascii"))


def create_session_token(user: dict) -> str:
    payload = {
        "uid": user["id"],
        "email": user["email"],
        "role": user["role"],
        "jti": secrets.token_urlsafe(16),
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
    }
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = _b64url_encode(hmac.new(_session_secret(), body.encode("ascii"), "sha256").digest())
    return f"{body}.{sig}"


def decode_session_token(token: str) -> dict | None:
    try:
        body, sig = token.split(".", 1)
        expected = _b64url_encode(hmac.new(_session_secret(), body.encode("ascii"), "sha256").digest())
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
        if payload.get("exp", 0) < int(time.time()):
            return None
        jti = payload.get("jti")
        if jti and jti in _REVOKED_TOKEN_IDS:
            return None
        return payload
    except Exception:
        return None


@contextmanager
def _db_connection():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="Database is not configured.")
    try:
        with psycopg.connect(database_url, connect_timeout=3) as connection:
            yield connection
    except psycopg.Error as error:
        logger.error("Auth DB error", exc_info=True)
        raise HTTPException(status_code=503, detail="Database is temporarily unavailable.") from error


def write_audit_log(
    connection,
    actor: dict | None,
    action: str,
    entity_type: str,
    entity_id: str = "",
    details: dict | None = None,
) -> None:
    connection.execute(
        """
        INSERT INTO audit_logs
            (actor_user_id, actor_email, actor_role, action, entity_type, entity_id, details)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (
            actor["id"] if actor else None,
            actor["email"] if actor else "public",
            actor["role"] if actor else "public",
            action,
            entity_type,
            entity_id,
            Jsonb(details or {}),
        ),
    )


def _extract_token(
    authorization: str | None = None,
    cookie_token: str | None = None,
) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        candidate = authorization[7:].strip()
        if candidate:
            return candidate
    if cookie_token:
        return cookie_token
    return None


def _load_user_by_id(user_id: str) -> dict | None:
    with _db_connection() as connection:
        row = connection.execute(
            """
            SELECT id, email, full_name, phone, role, station_code, committee_name, is_active, created_at
            FROM users WHERE id = %s
            """,
            (user_id,),
        ).fetchone()
    if not row or not row[7]:
        return None
    return {
        "id": row[0],
        "email": row[1],
        "full_name": row[2],
        "phone": row[3],
        "role": row[4],
        "station_code": row[5],
        "committee_name": row[6],
        "is_active": row[7],
        "created_at": row[8].isoformat(),
    }


def get_optional_user(
    authorization: str | None = Header(default=None),
    utsav_session: str | None = Cookie(default=None),
) -> dict | None:
    token = _extract_token(authorization, utsav_session)
    if not token:
        return None
    payload = decode_session_token(token)
    if not payload or not payload.get("uid"):
        return None
    return _load_user_by_id(payload["uid"])


def require_user(
    authorization: str | None = Header(default=None),
    utsav_session: str | None = Cookie(default=None),
) -> dict:
    user = get_optional_user(authorization, utsav_session)
    if not user:
        raise HTTPException(status_code=401, detail="Please sign in to access this resource.")
    return user


def require_roles(user: dict, allowed: tuple[Literal["admin", "officer", "organiser"], ...]) -> dict:
    if user["role"] not in allowed:
        raise HTTPException(
            status_code=403,
            detail=f"This action requires role: {', '.join(allowed)}.",
        )
    return user


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=5, max_length=160)
    full_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(default="", max_length=32)
    committee_name: str = Field(min_length=2, max_length=160)
    station_code: str | None = Field(default=None, pattern=r"^[A-Z0-9]{2,8}$")
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=1, max_length=128)


def _set_session_cookie(response: Response, token: str) -> None:
    secure = os.environ.get("COOKIE_SECURE", "false").strip().lower() in {"1", "true", "yes"}
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )


@router.post("/register", status_code=201)
def register_organiser(request: RegisterRequest, response: Response):
    email = request.email.strip().lower()
    if "@" not in email or "." not in email.split("@", 1)[-1]:
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    user_id = f"usr-{uuid.uuid4()}"
    with _db_connection() as connection:
        exists = connection.execute("SELECT 1 FROM users WHERE email = %s", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        station = request.station_code
        if station:
            st = connection.execute("SELECT 1 FROM police_stations WHERE code = %s", (station,)).fetchone()
            if not st:
                raise HTTPException(status_code=422, detail="Selected police station code was not found.")
        connection.execute(
            """
            INSERT INTO users
                (id, email, full_name, phone, password_hash, role, station_code, committee_name)
            VALUES (%s, %s, %s, %s, %s, 'organiser', %s, %s)
            """,
            (
                user_id,
                email,
                request.full_name.strip(),
                request.phone.strip(),
                hash_password(request.password),
                station,
                request.committee_name.strip(),
            ),
        )
        user = {
            "id": user_id,
            "email": email,
            "full_name": request.full_name.strip(),
            "phone": request.phone.strip(),
            "role": "organiser",
            "station_code": station,
            "committee_name": request.committee_name.strip(),
            "is_active": True,
        }
        write_audit_log(
            connection,
            user,
            "USER_REGISTERED",
            "user",
            user_id,
            {"role": "organiser", "committee_name": user["committee_name"]},
        )
        connection.commit()

    token = create_session_token(user)
    _set_session_cookie(response, token)
    return {"user": user}


@router.post("/login")
def login(request: LoginRequest, response: Response):
    email = request.email.strip().lower()
    with _db_connection() as connection:
        row = connection.execute(
            """
            SELECT id, email, full_name, phone, password_hash, role, station_code, committee_name, is_active
            FROM users WHERE email = %s
            """,
            (email,),
        ).fetchone()
        if not row or not row[8] or not verify_password(request.password, row[4]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        user = {
            "id": row[0],
            "email": row[1],
            "full_name": row[2],
            "phone": row[3],
            "role": row[5],
            "station_code": row[6],
            "committee_name": row[7],
            "is_active": row[8],
        }
        write_audit_log(connection, user, "USER_LOGIN", "user", user["id"])
        connection.commit()

    token = create_session_token(user)
    _set_session_cookie(response, token)
    return {"user": user}


@router.post("/logout")
def logout(
    response: Response,
    authorization: str | None = Header(default=None),
    utsav_session: str | None = Cookie(default=None),
):
    token = _extract_token(authorization, utsav_session)
    if token:
        payload = decode_session_token(token)
        if payload and payload.get("jti"):
            _REVOKED_TOKEN_IDS.add(payload["jti"])
            if len(_REVOKED_TOKEN_IDS) > 10000:
                _REVOKED_TOKEN_IDS.clear()
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"logged_out": True}


@router.get("/me")
def get_me(
    authorization: str | None = Header(default=None),
    utsav_session: str | None = Cookie(default=None),
):
    user = get_optional_user(authorization, utsav_session)
    return {"authenticated": user is not None, "user": user}
