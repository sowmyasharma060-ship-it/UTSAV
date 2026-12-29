"""Unit tests for platform helpers, upload validation, and RBAC gates."""

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import UploadFile

import auth
import main
import platform_api

client = TestClient(main.app)

USERS = {
    "admin": {"id": "usr-admin", "email": "admin@demo", "full_name": "Admin", "role": "admin", "station_code": "SMGT", "is_active": True},
    "officer": {"id": "usr-officer", "email": "officer@demo", "full_name": "Officer", "role": "officer", "station_code": "SMGT", "is_active": True},
    "organiser": {"id": "usr-org", "email": "org@demo", "full_name": "Organiser", "role": "organiser", "station_code": "SMGT", "is_active": True},
}


def auth_headers(monkeypatch, role: str):
    monkeypatch.setenv("AUTH_SESSION_SECRET", "s" * 48)
    monkeypatch.setattr(auth, "_load_user_by_id", lambda uid: USERS.get(role) if uid == USERS[role]["id"] else None)
    token = auth.create_session_token(USERS[role])
    return {"Authorization": f"Bearer {token}"}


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


@pytest.mark.parametrize("description,expected_cat,expected_priority", [
    ("Exposed electric wire causing shock hazard at the pandal", "safety", "critical"),
    ("DJ playing extremely loud music past 10 pm", "noise", "high"),
    ("Traffic jam and road block near the procession route", "traffic", "medium"),
    ("Garbage and plastic waste lying near the entrance", "sanitation", "low"),
    ("General suggestion about lighting", "other", "medium"),
])
def test_grievance_auto_classification(description, expected_cat, expected_priority):
    cat, priority, note = platform_api._classify_grievance(description, None)
    assert cat == expected_cat
    assert priority == expected_priority
    assert "review" in note.lower() or "station triage" in note


def test_grievance_category_override_without_matching_keyword():
    cat, priority, _ = platform_api._classify_grievance("General suggestion about lighting", "noise")
    assert cat == "noise"
    assert priority == "medium"


@pytest.mark.parametrize("raw", [
    "=HYPERLINK(\"http://evil\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1+1", "\r=cmd",
])
def test_csv_cell_neutralises_formula_injection(raw):
    cell = platform_api._csv_cell(raw)
    assert cell.startswith("'") or cell == ""


def test_csv_cell_preserves_plain_values():
    assert platform_api._csv_cell(None) == ""
    assert platform_api._csv_cell("SMG-SMGT-0001") == "SMG-SMGT-0001"
    assert platform_api._csv_cell(42) == "42"


@pytest.mark.parametrize("filename,expected", [
    ("../../etc/passwd", "passwd"),
    ("a/b/land owner NOC.pdf", "land_owner_NOC.pdf"),
    ("...hidden", "hidden"),
    ("", "document"),
])
def test_safe_filename(filename, expected):
    assert platform_api._safe_filename(filename) == expected


def test_haversine_shivamogga_distance():
    # ~1.6 km between two Shivamogga landmarks
    metres = platform_api._haversine_m(13.9308, 75.5688, 13.9234, 75.5818)
    assert 1500 < metres < 1800


def test_overlap_radius_reads_setting_and_falls_back():
    conn = FakeConnection([[({"value": 175},)]])
    assert platform_api._overlap_radius_m(conn) == 175.0
    bad = FakeConnection([[({"value": "not-a-number"},)]])
    assert platform_api._overlap_radius_m(bad) == 100.0
    empty = FakeConnection([[]])
    assert platform_api._overlap_radius_m(empty) == 100.0


def _upload(filename: str, content: bytes, content_type: str) -> UploadFile:
    from starlette.datastructures import Headers

    return UploadFile(
        filename=filename,
        file=__import__("io").BytesIO(content),
        headers=Headers({"content-type": content_type}),
    )


def test_upload_document_rejects_unsupported_type():
    import asyncio

    async def run():
        with pytest.raises(Exception) as exc:
            await platform_api._upload_document(_upload("shell.html", b"<html></html>", "text/html"), "documents/test")
        assert exc.value.status_code == 415

    asyncio.run(run())


def test_upload_document_enforces_size_limits():
    import asyncio

    async def run():
        with pytest.raises(Exception) as exc:
            await platform_api._upload_document(_upload("empty.pdf", b"", "application/pdf"), "documents/test")
        assert exc.value.status_code == 413

        with pytest.raises(Exception) as exc:
            await platform_api._upload_document(
                _upload("huge.pdf", b"x" * (platform_api.MAX_DOC_BYTES + 1), "application/pdf"),
                "documents/test",
            )
        assert exc.value.status_code == 413

    asyncio.run(run())


@pytest.mark.parametrize("role,expected", [("admin", 200), ("officer", 403), ("organiser", 403)])
def test_admin_users_requires_admin_role(monkeypatch, role, expected):
    headers = auth_headers(monkeypatch, role)
    if expected == 200:
        monkeypatch.setattr(platform_api, "_db", lambda: _fake_db_ctx([[]]))
    response = client.get("/api/platform/admin/users", headers=headers)
    assert response.status_code == expected


def _fake_db_ctx(responses):
    from contextlib import contextmanager

    conn = FakeConnection(responses)

    @contextmanager
    def _ctx():
        yield conn

    return _ctx()


@pytest.mark.parametrize("method,path,body,as_form", [
    ("POST", "/api/platform/applications/app-1/decision", {"decision": "approved"}, False),
    ("POST", "/api/platform/pandals/pdl-1/verify", {"verification_status": "verified", "field_lat": "13.93", "field_lon": "75.56"}, True),
    ("POST", "/api/platform/processions/prc-1/review", {"approval_status": "approved"}, False),
    ("POST", "/api/platform/immersion-points", {"name": "Point", "water_body": "River", "lat": 13.93, "lon": 75.56}, False),
    ("PATCH", "/api/platform/immersion-slots/slot-1", {"status": "scheduled"}, False),
    ("POST", "/api/platform/inspections", {"pandal_id": "pdl-1", "electrical_status": "pass", "fire_status": "pass", "structural_status": "pass", "crowd_status": "pass"}, True),
    ("GET", "/api/platform/grievances", None, False),
    ("PATCH", "/api/platform/grievances/grv-1", {"status": "resolved"}, False),
    ("POST", "/api/platform/alerts", {"title": "Alert", "message": "Body"}, False),
    ("PATCH", "/api/platform/alerts/alert-1/acknowledge", None, False),
    ("GET", "/api/platform/reports/export?report_type=pandals", None, False),
    ("GET", "/api/platform/admin/users", None, False),
    ("POST", "/api/platform/admin/users", {"email": "a@b.com", "full_name": "A B", "role": "officer", "password": "StrongPass@1"}, False),
    ("PATCH", "/api/platform/admin/users/usr-1", {"is_active": False}, False),
    ("POST", "/api/platform/admin/stations", {"code": "SMGT", "name": "Station", "lat": 13.93, "lon": 75.56}, False),
    ("GET", "/api/platform/admin/audit-logs", None, False),
    ("GET", "/api/platform/admin/settings", None, False),
    ("PATCH", "/api/platform/admin/settings", {"key": "overlap_radius_m", "value": {"value": 100}}, False),
    ("POST", "/api/platform/admin/seed-demo", None, False),
])
def test_organiser_is_blocked_from_staff_endpoints(monkeypatch, method, path, body, as_form):
    headers = auth_headers(monkeypatch, "organiser")
    response = client.request(method, path, headers=headers, data=body if as_form else None, json=None if as_form else body)
    assert response.status_code == 403, f"{method} {path} returned {response.status_code}: {response.text[:200]}"


@pytest.mark.parametrize("method,path", [
    ("GET", "/api/platform/applications"),
    ("GET", "/api/platform/pandals/pdl-1/documents"),
    ("GET", "/api/platform/documents/doc-1/download"),
    ("GET", "/api/platform/inspections"),
    ("GET", "/api/platform/compliance"),
    ("GET", "/api/platform/reports/export?report_type=stations"),
    ("GET", "/api/platform/admin/users"),
])
def test_unauthenticated_access_is_rejected(monkeypatch, method, path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    response = client.request(method, path)
    assert response.status_code == 401, f"{method} {path} returned {response.status_code}"
