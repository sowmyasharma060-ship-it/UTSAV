"""Unit tests for password hashing, signed sessions, and auth endpoints."""

import base64
import time
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

import auth
import main

client = TestClient(main.app)


class FakeCursor:
    def __init__(self, rows=None):
        self._rows = rows or []

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return self._rows


class FakeConnection:
    def __init__(self, responses=None):
        self.responses = list(responses or [])
        self.statements = []

    def execute(self, sql, params=None):
        self.statements.append((sql, params))
        rows = self.responses.pop(0) if self.responses else []
        return FakeCursor(rows)

    def commit(self):
        pass


def fake_db(monkeypatch, responses=None, connection=None):
    conn = connection or FakeConnection(responses)

    @contextmanager
    def _fake():
        yield conn

    monkeypatch.setattr(auth, "_db_connection", _fake)
    return conn


def test_password_hash_uses_scrypt_with_unique_salts():
    first = auth.hash_password("StrongPass@2026")
    second = auth.hash_password("StrongPass@2026")

    assert first.startswith("scrypt$")
    assert first != second
    assert auth.verify_password("StrongPass@2026", first)
    assert auth.verify_password("StrongPass@2026", second)
    assert not auth.verify_password("WrongPass@2026", first)


@pytest.mark.parametrize("stored", ["", "bcrypt$abc$def", "scrypt$not-base64$$", "scrypt$$"])
def test_verify_password_rejects_invalid_hashes(stored):
    assert not auth.verify_password("anything", stored)


def test_session_token_roundtrip_and_tamper_detection(monkeypatch):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "a" * 48)
    monkeypatch.setattr(auth, "_FALLBACK_DEV_SECRET", b"x" * 32)
    user = {"id": "usr-1", "email": "a@example.com", "role": "officer"}

    token = auth.create_session_token(user)
    payload = auth.decode_session_token(token)

    assert payload["uid"] == "usr-1"
    assert payload["role"] == "officer"
    assert payload["exp"] > int(time.time())
    assert auth.decode_session_token(token[:-1] + ("A" if token[-1] != "A" else "B")) is None
    assert auth.decode_session_token("not-a-token") is None


def test_session_token_expires(monkeypatch):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "b" * 48)
    token = auth.create_session_token({"id": "usr-1", "email": "a@example.com", "role": "admin"})
    monkeypatch.setattr(auth.time, "time", lambda: time.time() + auth.SESSION_TTL_SECONDS + 1)
    assert auth.decode_session_token(token) is None


def test_session_secret_requires_32_chars_or_uses_fallback(monkeypatch):
    fallback = b"f" * 32
    monkeypatch.setattr(auth, "_FALLBACK_DEV_SECRET", fallback)
    monkeypatch.delenv("AUTH_SESSION_SECRET", raising=False)
    monkeypatch.delenv("NOC_SIGNING_SECRET", raising=False)
    assert auth._session_secret() == fallback

    monkeypatch.setenv("NOC_SIGNING_SECRET", "short")
    assert auth._session_secret() == fallback

    monkeypatch.setenv("AUTH_SESSION_SECRET", "c" * 40)
    assert auth._session_secret() == b"c" * 40


def test_extract_token_prefers_bearer_over_cookie():
    assert auth._extract_token("Bearer abc.def", "cookie.token") == "abc.def"
    assert auth._extract_token(None, "cookie.token") == "cookie.token"
    assert auth._extract_token("Basic abc", None) is None


def test_require_roles_allows_only_listed_roles():
    user = {"role": "officer"}
    assert auth.require_roles(user, ("admin", "officer")) == user
    with pytest.raises(Exception) as exc:
        auth.require_roles(user, ("admin",))
    assert exc.value.status_code == 403


def test_auth_me_without_token_does_not_touch_db(monkeypatch):
    def forbidden():
        raise AssertionError("DB should not be queried without a session token")

    monkeypatch.setattr(auth, "_load_user_by_id", forbidden)
    response = client.get("/api/auth/me")
    assert response.status_code == 200
    assert response.json() == {"authenticated": False, "user": None}


def test_login_success_sets_session_cookie(monkeypatch):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "d" * 48)
    password_hash = auth.hash_password("Admin@2026!")
    row = (
        "usr-admin", "admin@shivamoggapolice.demo", "Admin", "9999999999",
        password_hash, "admin", "SMGT", "Police", True,
    )
    conn = fake_db(monkeypatch, [[row]])

    response = client.post("/api/auth/login", json={
        "email": "ADMIN@shivamoggapolice.demo", "password": "Admin@2026!",
    })

    assert response.status_code == 200
    body = response.json()
    assert body["user"]["role"] == "admin"
    assert "token" not in body
    assert auth.decode_session_token(response.cookies["utsav_session"])["uid"] == "usr-admin"
    assert "utsav_session" in response.cookies
    assert any("USER_LOGIN" in str(params) for _, params in conn.statements)


def test_login_invalid_credentials_returns_401(monkeypatch):
    fake_db(monkeypatch, [[]])
    response = client.post("/api/auth/login", json={
        "email": "nobody@example.com", "password": "wrong",
    })
    assert response.status_code == 401


def test_register_organiser_success_and_duplicate(monkeypatch):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "e" * 48)
    conn = fake_db(monkeypatch, [[], [( "SMGT",)], []])

    response = client.post("/api/auth/register", json={
        "email": "New.Organiser@Example.com",
        "full_name": "New Organiser",
        "phone": "9845000000",
        "committee_name": "Test Committee",
        "station_code": "SMGT",
        "password": "Organiser@2026!",
    })

    assert response.status_code == 201
    assert response.json()["user"]["email"] == "new.organiser@example.com"
    assert response.json()["user"]["role"] == "organiser"
    assert any("USER_REGISTERED" in str(params) for _, params in conn.statements)

    fake_db(monkeypatch, [[(1,)]])
    duplicate = client.post("/api/auth/register", json={
        "email": "new.organiser@example.com",
        "full_name": "New Organiser",
        "committee_name": "Test Committee",
        "password": "Organiser@2026!",
    })
    assert duplicate.status_code == 409


def test_register_rejects_unknown_station_and_invalid_email(monkeypatch):
    fake_db(monkeypatch, [[], []])
    unknown = client.post("/api/auth/register", json={
        "email": "org@example.com", "full_name": "Organiser",
        "committee_name": "Committee", "station_code": "NOPE", "password": "StrongPass@1",
    })
    assert unknown.status_code == 422

    bad_email = client.post("/api/auth/register", json={
        "email": "not-an-email", "full_name": "Organiser",
        "committee_name": "Committee", "password": "StrongPass@1",
    })
    assert bad_email.status_code == 422


def test_logout_clears_session_cookie_and_revokes_token(monkeypatch):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "e" * 48)
    token = auth.create_session_token({"id": "usr-1", "email": "a@b.com", "role": "admin"})
    assert auth.decode_session_token(token) is not None

    response = client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    assert response.json() == {"logged_out": True}
    cookie = response.headers.get("set-cookie", "")
    assert "utsav_session=" in cookie
    assert "Max-Age=0" in cookie or "expires=" in cookie.lower()
    assert auth.decode_session_token(token) is None


def test_session_cookie_can_be_secure(monkeypatch):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "d" * 48)
    monkeypatch.setenv("COOKIE_SECURE", "true")
    row = (
        "usr-admin", "admin@demo", "Admin", "9999999999",
        auth.hash_password("Admin@2026!"), "admin", "SMGT", "Police", True,
    )
    fake_db(monkeypatch, [[row]])
    response = client.post("/api/auth/login", json={"email": "admin@demo", "password": "Admin@2026!"})
    assert response.status_code == 200
    assert "Secure" in response.headers.get("set-cookie", "")


def test_me_uses_bearer_token_and_rejects_deactivated_user(monkeypatch):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "f" * 48)
    token = auth.create_session_token({"id": "usr-officer", "email": "o@demo", "role": "officer"})
    from datetime import datetime

    created = datetime(2026, 1, 1)
    user_row = ("usr-officer", "o@demo", "Officer", "999", "officer", "SMGT", "PS", False, created)
    fake_db(monkeypatch, [[user_row]])
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()["authenticated"] is False

    active_row = user_row[:7] + (True, created)
    fake_db(monkeypatch, [[active_row]])
    result = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()
    assert result["authenticated"] is True
    assert result["user"]["role"] == "officer"
