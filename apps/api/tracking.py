import hashlib
import hmac
import json
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated

import redis
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/tracking", tags=["live tracking"])

SESSION_INDEX = "tracking:sessions:expiry"
LOCATION_TTL_SECONDS = 90
MAX_SESSION_TTL_HOURS = 24


class CreateTrackingSession(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_name: str = Field(min_length=1, max_length=120)
    expires_in_hours: int = Field(default=12, ge=1, le=MAX_SESSION_TTL_HOURS)


class StartTracking(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consented: bool


class LocationUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: float = Field(ge=0, le=10000)
    observed_at: datetime


def _session_key(session_id: str) -> str:
    return f"tracking:session:{session_id}"


def _location_key(session_id: str) -> str:
    return f"tracking:location:{session_id}"


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _redis_client():
    url = os.environ.get("REDIS_URL")
    if not url:
        raise HTTPException(status_code=503, detail="Live tracking storage is not configured.")
    return redis.Redis.from_url(
        url,
        decode_responses=True,
        socket_connect_timeout=2,
        socket_timeout=2,
    )


def _session_ttl(session: dict) -> int:
    expires_at = datetime.fromisoformat(session["expires_at"])
    return max(1, int((expires_at - datetime.now(timezone.utc)).total_seconds()))


def _load_session(client, session_id: str) -> dict:
    serialized = client.get(_session_key(session_id))
    if not serialized:
        raise HTTPException(status_code=404, detail="This tracking link is invalid or expired.")
    try:
        session = json.loads(serialized)
    except (ValueError, TypeError) as error:
        logger.warning("Tracking session record could not be decoded")
        raise HTTPException(status_code=503, detail="Tracking session data is unavailable.") from error
    if session.get("revoked") or session.get("completed"):
        raise HTTPException(status_code=410, detail="This tracking session has ended.")
    if datetime.fromisoformat(session["expires_at"]) <= datetime.now(timezone.utc):
        client.delete(_session_key(session_id), _location_key(session_id))
        client.zrem(SESSION_INDEX, session_id)
        raise HTTPException(status_code=410, detail="This tracking link has expired.")
    return session


def _bearer_value(authorization: str | None) -> str:
    if not authorization:
        raise HTTPException(status_code=401, detail="A tracking token is required.")
    scheme, separator, token = authorization.partition(" ")
    if not separator or scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(status_code=401, detail="A valid bearer token is required.")
    return token.strip()


def _require_admin(authorization: Annotated[str | None, Header()] = None) -> None:
    configured_token = os.environ.get("TRACKING_ADMIN_TOKEN", "")
    if len(configured_token) < 32:
        raise HTTPException(
            status_code=503,
            detail="Tracking link management is not configured with a strong server token.",
        )
    supplied_token = _bearer_value(authorization)
    if not hmac.compare_digest(supplied_token, configured_token):
        raise HTTPException(status_code=403, detail="Tracking link management is not authorized.")


def _redis_failure(error: RedisError):
    logger.warning("Redis is unavailable for live tracking", exc_info=True)
    raise HTTPException(
        status_code=503,
        detail="Live tracking storage is temporarily unavailable.",
    ) from error


@router.post("/sessions")
def create_tracking_session(
    request: CreateTrackingSession,
    authorization: Annotated[str | None, Header()] = None,
):
    _require_admin(authorization)
    event_name = request.event_name.strip()
    if not event_name:
        raise HTTPException(status_code=422, detail="Enter an event name.")

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=request.expires_in_hours)
    token = secrets.token_urlsafe(32)
    session_id = _digest(token)
    session = {
        "session_id": session_id,
        "event_name": event_name,
        "created_at": now.isoformat(),
        "expires_at": expires_at.isoformat(),
        "active": False,
        "completed": False,
        "revoked": False,
        "consent_given_at": None,
        "stopped_at": None,
    }

    try:
        client = _redis_client()
        client.set(
            _session_key(session_id),
            json.dumps(session),
            ex=request.expires_in_hours * 60 * 60,
        )
        client.zadd(SESSION_INDEX, {session_id: expires_at.timestamp()})
    except RedisError as error:
        _redis_failure(error)

    return {
        "session_id": session_id,
        "event_name": event_name,
        "expires_at": expires_at.isoformat(),
        "tracking_path": f"/#/track/{token}",
    }


@router.get("/sessions")
def list_tracking_sessions(
    authorization: Annotated[str | None, Header()] = None,
):
    _require_admin(authorization)
    now = datetime.now(timezone.utc)
    try:
        client = _redis_client()
        client.zremrangebyscore(SESSION_INDEX, "-inf", now.timestamp())
        session_ids = client.zrangebyscore(SESSION_INDEX, now.timestamp(), "+inf")
        sessions = []
        for session_id in session_ids:
            serialized = client.get(_session_key(session_id))
            if not serialized:
                client.zrem(SESSION_INDEX, session_id)
                continue
            session = json.loads(serialized)
            location_data = client.get(_location_key(session_id))
            sessions.append(
                {
                    "session_id": session_id,
                    "event_name": session["event_name"],
                    "expires_at": session["expires_at"],
                    "active": session["active"],
                    "completed": session["completed"],
                    "location": json.loads(location_data) if location_data else None,
                }
            )
    except RedisError as error:
        _redis_failure(error)
    except (ValueError, KeyError, TypeError) as error:
        logger.warning("Tracking session index contains invalid data")
        raise HTTPException(status_code=503, detail="Tracking session data is unavailable.") from error

    return {"sessions": sessions}


@router.delete("/sessions/{session_id}")
def revoke_tracking_session(
    session_id: str,
    authorization: Annotated[str | None, Header()] = None,
):
    _require_admin(authorization)
    if len(session_id) != 64 or any(character not in "0123456789abcdef" for character in session_id):
        raise HTTPException(status_code=404, detail="Tracking session not found.")
    try:
        client = _redis_client()
        session = _load_session(client, session_id)
        session["active"] = False
        session["revoked"] = True
        session["completed"] = True
        session["stopped_at"] = datetime.now(timezone.utc).isoformat()
        client.set(_session_key(session_id), json.dumps(session), ex=_session_ttl(session))
        client.delete(_location_key(session_id))
        client.zrem(SESSION_INDEX, session_id)
    except RedisError as error:
        _redis_failure(error)
    return {"revoked": True, "location_deleted": True}


@router.get("/participant/session")
def get_participant_session(
    authorization: Annotated[str | None, Header()] = None,
):
    token = _bearer_value(authorization)
    session_id = _digest(token)
    try:
        session = _load_session(_redis_client(), session_id)
    except RedisError as error:
        _redis_failure(error)
    return {
        "event_name": session["event_name"],
        "expires_at": session["expires_at"],
        "active": session["active"],
        "completed": session["completed"],
    }


@router.post("/participant/start")
def start_participant_tracking(
    request: StartTracking,
    authorization: Annotated[str | None, Header()] = None,
):
    if not request.consented:
        raise HTTPException(status_code=400, detail="Explicit location-sharing consent is required.")
    token = _bearer_value(authorization)
    session_id = _digest(token)
    try:
        client = _redis_client()
        session = _load_session(client, session_id)
        if not session["active"]:
            session["active"] = True
            session["consent_given_at"] = datetime.now(timezone.utc).isoformat()
            client.set(_session_key(session_id), json.dumps(session), ex=_session_ttl(session))
    except RedisError as error:
        _redis_failure(error)
    return {"active": True, "event_name": session["event_name"]}


@router.post("/participant/location")
def update_participant_location(
    request: LocationUpdate,
    authorization: Annotated[str | None, Header()] = None,
):
    token = _bearer_value(authorization)
    session_id = _digest(token)
    try:
        client = _redis_client()
        session = _load_session(client, session_id)
        if not session["active"]:
            raise HTTPException(status_code=409, detail="Start live sharing before sending location.")
        remaining_ttl = _session_ttl(session)
        client.set(
            _location_key(session_id),
            json.dumps(
                {
                    "latitude": request.latitude,
                    "longitude": request.longitude,
                    "accuracy_m": request.accuracy_m,
                    "observed_at": request.observed_at.isoformat(),
                    "received_at": datetime.now(timezone.utc).isoformat(),
                }
            ),
            ex=min(LOCATION_TTL_SECONDS, remaining_ttl),
        )
    except RedisError as error:
        _redis_failure(error)
    return {
        "accepted": True,
        "location_expires_in_seconds": min(LOCATION_TTL_SECONDS, remaining_ttl),
    }


@router.post("/participant/stop")
def stop_participant_tracking(
    authorization: Annotated[str | None, Header()] = None,
):
    token = _bearer_value(authorization)
    session_id = _digest(token)
    try:
        client = _redis_client()
        session = _load_session(client, session_id)
        session["active"] = False
        session["completed"] = True
        session["stopped_at"] = datetime.now(timezone.utc).isoformat()
        client.set(_session_key(session_id), json.dumps(session), ex=_session_ttl(session))
        client.delete(_location_key(session_id))
        client.zrem(SESSION_INDEX, session_id)
    except RedisError as error:
        _redis_failure(error)
    return {"stopped": True, "location_deleted": True}
