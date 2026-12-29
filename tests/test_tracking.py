import json
import re
from urllib.parse import urlparse

import pytest
from fastapi.testclient import TestClient

import main
import tracking


ADMIN_TOKEN = "test-admin-token-with-at-least-32-characters"
client = TestClient(main.app)


class FakeRedis:
    def __init__(self):
        self.values = {}
        self.expiries = {}
        self.sorted_sets = {}

    def get(self, key):
        return self.values.get(key)

    def set(self, key, value, ex=None):
        self.values[key] = value
        self.expiries[key] = ex

    def delete(self, *keys):
        deleted = 0
        for key in keys:
            deleted += key in self.values
            self.values.pop(key, None)
            self.expiries.pop(key, None)
        return deleted

    def zadd(self, key, values):
        self.sorted_sets.setdefault(key, {}).update(values)

    def zrem(self, key, member):
        self.sorted_sets.setdefault(key, {}).pop(member, None)

    def zremrangebyscore(self, key, minimum, maximum):
        members = self.sorted_sets.setdefault(key, {})
        expired = [member for member, score in members.items() if score <= float(maximum)]
        for member in expired:
            members.pop(member, None)

    def zrangebyscore(self, key, minimum, maximum):
        members = self.sorted_sets.setdefault(key, {})
        upper = float("inf") if maximum == "+inf" else float(maximum)
        lower = float("-inf") if minimum == "-inf" else float(minimum)
        return [
            member
            for member, score in sorted(members.items(), key=lambda item: item[1])
            if lower <= score <= upper
        ]


@pytest.fixture
def fake_redis(monkeypatch):
    store = FakeRedis()
    monkeypatch.setattr(tracking, "_redis_client", lambda: store)
    monkeypatch.setenv("TRACKING_ADMIN_TOKEN", ADMIN_TOKEN)
    return store


def create_session():
    response = client.post(
        "/api/tracking/sessions",
        headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
        json={"event_name": "Ganapathi procession", "expires_in_hours": 12},
    )
    assert response.status_code == 200
    tracking_path = response.json()["tracking_path"]
    token = tracking_path.rsplit("/", 1)[-1]
    return response.json(), token


def test_admin_authentication_required(monkeypatch):
    monkeypatch.delenv("TRACKING_ADMIN_TOKEN", raising=False)

    response = client.get("/api/tracking/sessions")

    assert response.status_code == 503


def test_link_creation_hashes_token_and_session_is_pending(fake_redis):
    invitation, token = create_session()

    assert re.fullmatch(r"[A-Za-z0-9_-]{40,}", token)
    assert token not in json.dumps(fake_redis.values)
    assert f"tracking:session:{tracking._digest(token)}" in fake_redis.values

    session = client.get(
        "/api/tracking/participant/session",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert session.status_code == 200
    assert session.json()["active"] is False
    assert urlparse(invitation["tracking_path"]).path == "/"


def test_consent_location_ttl_and_stop_delete_location(fake_redis):
    _, token = create_session()
    auth = {"Authorization": f"Bearer {token}"}

    denied = client.post(
        "/api/tracking/participant/start",
        headers=auth,
        json={"consented": False},
    )
    assert denied.status_code == 400

    started = client.post(
        "/api/tracking/participant/start",
        headers=auth,
        json={"consented": True},
    )
    assert started.status_code == 200
    location = client.post(
        "/api/tracking/participant/location",
        headers=auth,
        json={
            "latitude": 13.93,
            "longitude": 75.57,
            "accuracy_m": 12,
            "observed_at": "2025-01-01T10:00:00Z",
        },
    )
    assert location.status_code == 200

    session_id = tracking._digest(token)
    assert fake_redis.expiries[tracking._location_key(session_id)] == tracking.LOCATION_TTL_SECONDS
    listed = client.get(
        "/api/tracking/sessions",
        headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
    )
    assert listed.json()["sessions"][0]["location"]["latitude"] == 13.93

    stopped = client.post("/api/tracking/participant/stop", headers=auth)
    assert stopped.status_code == 200
    assert tracking._location_key(session_id) not in fake_redis.values


def test_invalid_coordinates_and_revocation(fake_redis):
    _, token = create_session()
    auth = {"Authorization": f"Bearer {token}"}
    client.post(
        "/api/tracking/participant/start",
        headers=auth,
        json={"consented": True},
    )
    invalid_location = client.post(
        "/api/tracking/participant/location",
        headers=auth,
        json={
            "latitude": 91,
            "longitude": 75.57,
            "accuracy_m": 12,
            "observed_at": "2025-01-01T10:00:00Z",
        },
    )
    assert invalid_location.status_code == 422

    session_id = tracking._digest(token)
    fake_redis.set(
        tracking._location_key(session_id),
        json.dumps({"latitude": 13.93}),
        ex=tracking.LOCATION_TTL_SECONDS,
    )
    revoked = client.delete(
        f"/api/tracking/sessions/{session_id}",
        headers={"Authorization": f"Bearer {ADMIN_TOKEN}"},
    )
    assert revoked.status_code == 200
    assert tracking._location_key(session_id) not in fake_redis.values
    assert fake_redis.zrangebyscore(tracking.SESSION_INDEX, "-inf", "+inf") == []
