"""Integration tests for the full PS-03 platform against a disposable Postgres test database.

Run with UTSAV_TEST_DATABASE_URL pointing at a PostGIS database whose schema can be
truncated (e.g. festival_ops_test inside the Compose network). Skipped by default so
the unit suite stays runnable without Docker.
"""

import base64
import os
from datetime import date

import psycopg
import pytest
from fastapi.testclient import TestClient

import db_bootstrap
import main
import operations
import platform_api

pytestmark = pytest.mark.integration

PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV0sAAAAASUVORK5CYII="
)
PDF_HEADER = b"%PDF-1.4\n%%EOF\n"

ADMIN = {"email": "admin@shivamoggapolice.demo", "password": "Admin@2026!"}
OFFICER = {"email": "officer@shivamoggapolice.demo", "password": "Officer@2026!"}
ORGANISER = {"email": "organiser@ganapathi.demo", "password": "Organiser@2026!"}


@pytest.fixture(scope="session")
def test_db_url():
    url = os.environ.get("UTSAV_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set UTSAV_TEST_DATABASE_URL to run platform integration tests.")
    try:
        with psycopg.connect(url, connect_timeout=3):
            pass
    except psycopg.Error as exc:
        pytest.skip(f"Test database unreachable: {exc}")
    os.environ["DATABASE_URL"] = url
    os.environ["NOC_SIGNING_SECRET"] = "n" * 48
    os.environ["AUTH_SESSION_SECRET"] = "a" * 48
    os.environ.setdefault("MINIO_ENDPOINT", "http://minio:9000")
    os.environ.setdefault("MINIO_ROOT_USER", "localdevadmin")
    os.environ.setdefault("MINIO_ROOT_PASSWORD", "localdevpassword")
    os.environ.setdefault("MINIO_BUCKET", "festival-media")
    return url


@pytest.fixture(scope="session", autouse=True)
def disable_websocket_broadcast():
    async def _noop(_payload):
        return None

    mp = pytest.MonkeyPatch()
    mp.setattr(operations.events, "broadcast", _noop)
    yield
    mp.undo()


@pytest.fixture()
def db(test_db_url):
    with psycopg.connect(test_db_url, autocommit=True) as conn:
        tables = conn.execute(
            """
            SELECT tablename FROM pg_tables
            WHERE schemaname = 'public' AND tablename NOT IN ('spatial_ref_sys')
            """
        ).fetchall()
        if tables:
            names = ", ".join(f'"{t[0]}"' for t in tables)
            conn.execute(f"TRUNCATE TABLE {names} RESTART IDENTITY CASCADE")
    db_bootstrap.bootstrap_database()
    return test_db_url


@pytest.fixture()
def client(db):
    return TestClient(main.app)


def login(client, creds):
    response = client.post("/api/auth/login", json=creds)
    assert response.status_code == 200, response.text
    return response.json()["user"], {"Authorization": f"Bearer {response.json()['token']}"}


def register_pandal(client, headers, **overrides):
    payload = {
        "name": "Integration Test Ganapathi",
        "committee_name": "Integration Committee",
        "organiser_name": "Test Organiser",
        "organiser_phone": "9845009999",
        "station_code": "SMGT",
        "address": "Main Road, Shivamogga",
        "location": {"lat": 13.9332, "lon": 75.5671},
        "expected_crowd": 1200,
        "past_incidents_count": 0,
        "installation_date": date(2026, 9, 5).isoformat(),
        "immersion_day_wave": "day_5",
        "immersion_date": date(2026, 9, 9).isoformat(),
        "has_dj": False,
    }
    payload.update(overrides)
    response = client.post("/api/platform/pandals", headers=headers, json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def test_full_demo_lifecycle(client):
    _, admin_h = login(client, ADMIN)
    _, officer_h = login(client, OFFICER)
    _, org_h = login(client, ORGANISER)

    # Registration + category suggestion + overlap check
    reg = register_pandal(client, org_h)
    pandal_id, app_id = reg["pandal_id"], reg["application_id"]
    assert reg["official_number"].startswith("SMG-SMGT-")
    assert reg["suggested_category"] in ("A", "B", "C")

    # Document upload, listing, download
    doc = client.post(
        f"/api/platform/pandals/{pandal_id}/documents",
        headers=org_h,
        data={"doc_type": "identity_proof"},
        files={"file": ("proof.png", PNG_1PX, "image/png")},
    )
    assert doc.status_code == 201, doc.text
    doc_id = doc.json()["id"]
    assert client.get(f"/api/platform/pandals/{pandal_id}/documents", headers=org_h).status_code == 200
    dl = client.get(f"/api/platform/documents/{doc_id}/download", headers=org_h)
    assert dl.status_code == 200 and dl.content == PNG_1PX

    # Officer field verification (drift < 50 m)
    ver = client.post(
        f"/api/platform/pandals/{pandal_id}/verify",
        headers=officer_h,
        data={"verification_status": "verified", "field_lat": "13.93322", "field_lon": "75.56708"},
    )
    assert ver.status_code == 200, ver.text
    assert ver.json()["gps_drift_m"] < 50

    # Set all four department clearances (officer)
    for dept in ("police", "electricity_mescom", "fire", "municipal"):
        r = client.patch(
            f"/api/operations/applications/{app_id}/clearances/{dept}",
            headers=officer_h,
            json={"status": "approved", "remarks": "OK"},
        )
        assert r.status_code == 200, r.text

    # Admin decision + signed QR
    decision = client.post(
        f"/api/platform/applications/{app_id}/decision",
        headers=admin_h,
        json={"decision": "approved", "remarks": "All clearances verified"},
    )
    assert decision.status_code == 200, decision.text
    qr = decision.json()["qr_data"]
    assert qr.startswith("NOC1.")

    verification = client.get("/api/platform/certificates/verify", params={"qr": qr})
    assert verification.status_code == 200 and verification.json()["valid"] is True
    assert client.get("/api/platform/applications/track/" + reg["official_number"]).status_code == 200

    # Inspection → corrective action → resolution
    insp = client.post(
        "/api/platform/inspections",
        headers=officer_h,
        data={
            "pandal_id": pandal_id,
            "electrical_status": "fail",
            "fire_status": "pass",
            "structural_status": "pass",
            "crowd_status": "pass",
            "observations": "Exposed wiring near stage",
        },
    )
    assert insp.status_code == 201, insp.text
    assert insp.json()["overall_status"] == "fail"
    compliance = client.get("/api/platform/compliance", headers=officer_h).json()
    actions = [c for c in compliance["corrective_actions"] if c["inspection_id"] == insp.json()["id"]]
    assert len(actions) == 1 and actions[0]["status"] == "open"
    ca_id = actions[0]["id"]
    assert client.patch(
        f"/api/platform/corrective-actions/{ca_id}", headers=org_h,
        json={"status": "submitted", "action_taken": "Wiring insulated"},
    ).status_code == 200
    assert client.patch(
        f"/api/platform/corrective-actions/{ca_id}", headers=officer_h,
        json={"status": "verified"},
    ).status_code == 200

    # Grievance → auto-priority → officer update → public tracking
    grv = client.post(
        "/api/platform/grievances",
        data={"description": "Electric shock hazard and loose wires near main gate", "reporter_name": "Citizen"},
    )
    assert grv.status_code == 201, grv.text
    gid = grv.json()["id"]
    code = grv.json()["tracking_code"]
    assert grv.json()["auto_priority"] == "critical"
    assert client.get(f"/api/platform/grievances/track/{code}").status_code == 200
    assert client.patch(
        f"/api/platform/grievances/{gid}", headers=officer_h,
        json={"status": "resolved", "action_taken": "Power isolated"},
    ).status_code == 200
    assert client.get(f"/api/platform/grievances/track/{code}").json()["status"] == "resolved"

    # Alerts + analytics + CSV exports
    alert = client.post(
        "/api/platform/alerts", headers=officer_h,
        json={"title": "Sector advisory", "message": "Keep away from Stage 2", "severity": "warning"},
    )
    assert alert.status_code == 201
    assert client.patch(f"/api/platform/alerts/{alert.json()['id']}/acknowledge", headers=officer_h).status_code == 200
    assert client.get("/api/platform/analytics/summary").status_code == 200
    for rt in ("pandals", "grievances", "inspections", "stations"):
        r = client.get("/api/platform/reports/export", params={"report_type": rt}, headers=officer_h)
        assert r.status_code == 200 and "," in r.text

    # Admin user + settings + audit logs
    new_user = client.post(
        "/api/platform/admin/users", headers=admin_h,
        json={"email": "temp@demo", "full_name": "Temp Officer", "role": "officer", "password": "StrongPass@1"},
    )
    assert new_user.status_code == 201
    assert client.patch(
        f"/api/platform/admin/users/{new_user.json()['id']}", headers=admin_h,
        json={"is_active": False},
    ).status_code == 200
    assert client.get("/api/platform/admin/audit-logs", headers=admin_h).status_code == 200


def test_approval_guards_and_revocation(client):
    _, admin_h = login(client, ADMIN)
    _, org_h = login(client, ORGANISER)

    disputed = register_pandal(client, org_h, name="Disputed Land Pandal", is_disputed=True)
    r = client.post(
        f"/api/platform/applications/{disputed['application_id']}/decision", headers=admin_h,
        json={"decision": "approved"},
    )
    assert r.status_code == 409

    private = register_pandal(
        client, org_h, name="Private Land Pandal", land_type="Private", landowner_noc_uploaded=True,
    )
    r = client.post(
        f"/api/platform/applications/{private['application_id']}/decision", headers=admin_h,
        json={"decision": "approved"},
    )
    # Client-supplied NOC flag must not bypass the real document requirement.
    assert r.status_code == 409

    # Legitimate approval requires all four clearances
    for dept in ("police", "electricity_mescom", "fire", "municipal"):
        assert client.patch(
            f"/api/operations/applications/{private['application_id']}/clearances/{dept}",
            headers=admin_h, json={"status": "approved"},
        ).status_code == 200
    r = client.post(
        f"/api/platform/applications/{private['application_id']}/decision", headers=admin_h,
        json={"decision": "approved"},
    )
    assert r.status_code == 200, r.text
    cert_id = r.json()["certificate_id"]
    qr = r.json()["qr_data"]

    # Re-decision of an already approved application must not be allowed
    assert client.post(
        f"/api/platform/applications/{private['application_id']}/decision", headers=admin_h,
        json={"decision": "rejected"},
    ).status_code == 409

    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        conn.execute("UPDATE permission_certificates SET revoked = TRUE WHERE id = %s", (cert_id,))
        conn.commit()
    assert client.get("/api/platform/certificates/verify", params={"qr": qr}).json()["valid"] is False


def test_qr_tampering_is_rejected(client):
    _, admin_h = login(client, ADMIN)
    _, org_h = login(client, ORGANISER)
    reg = register_pandal(client, org_h, name="QR Test Pandal")
    for dept in ("police", "electricity_mescom", "fire", "municipal"):
        client.patch(
            f"/api/operations/applications/{reg['application_id']}/clearances/{dept}",
            headers=admin_h, json={"status": "approved"},
        )
    qr = client.post(
        f"/api/platform/applications/{reg['application_id']}/decision", headers=admin_h,
        json={"decision": "approved"},
    ).json()["qr_data"]
    body, sig = qr.split(".")
    tampered = f"NOC1.{body}.{'A' if sig[-1] != 'A' else 'B'}"
    result = client.get("/api/platform/certificates/verify", params={"qr": tampered}).json()
    assert result["valid"] is False
    assert "signature" in result["reason"].lower()


def test_upload_magic_bytes_and_organiser_isolation(client):
    _, org_h = login(client, ORGANISER)
    reg = register_pandal(client, org_h, name="Upload Test Pandal")
    pandal_id = reg["pandal_id"]

    bad = client.post(
        f"/api/platform/pandals/{pandal_id}/documents", headers=org_h,
        data={"doc_type": "landowner_noc"},
        files={"file": ("fake.pdf", b"<html>not a pdf</html>", "application/pdf")},
    )
    assert bad.status_code == 415, bad.text

    good = client.post(
        f"/api/platform/pandals/{pandal_id}/documents", headers=org_h,
        data={"doc_type": "landowner_noc"},
        files={"file": ("noc.pdf", PDF_HEADER, "application/pdf")},
    )
    assert good.status_code == 201, good.text

    # A second organiser cannot read or download the first organiser's documents
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        conn.execute(
            """
            INSERT INTO users (id, email, full_name, password_hash, role, station_code, committee_name)
            VALUES ('usr-other', 'other@demo', 'Other', %s, 'organiser', 'KOTE', 'Other Committee')
            """,
            ("invalid-hash",),
        )
        conn.commit()
    token = client.post("/api/auth/login", json={"email": "other@demo", "password": "x"})
    # Can't log in with an invalid hash; use a real password hash instead
    from auth import hash_password

    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        conn.execute("UPDATE users SET password_hash = %s WHERE id = 'usr-other'", (hash_password("OtherPass@1"),))
        conn.commit()
    other_h = {"Authorization": f"Bearer {client.post('/api/auth/login', json={'email': 'other@demo', 'password': 'OtherPass@1'}).json()['token']}"}

    assert client.get(f"/api/platform/pandals/{pandal_id}/documents", headers=other_h).status_code == 403
    assert client.get(f"/api/platform/documents/{good.json()['id']}/download", headers=other_h).status_code == 403

    # Organisers cannot view staff-only inspection / grievance / alert surfaces
    _, officer_h = login(client, OFFICER)
    assert client.get("/api/platform/inspections", headers=org_h).status_code == 403
    assert client.get("/api/platform/compliance", headers=org_h).status_code == 403
    assert client.get("/api/platform/grievances", headers=org_h).status_code == 403
    assert client.get("/api/platform/alerts", headers=org_h).status_code == 403
    assert client.get("/api/platform/reports/export?report_type=pandals", headers=org_h).status_code == 403


def test_csv_formula_injection_neutralised_in_export(client):
    _, officer_h = login(client, OFFICER)
    client.post(
        "/api/platform/grievances",
        data={"description": "Noise complaint for CSV check"},
    )
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        conn.execute("UPDATE grievances SET action_taken = '=HYPERLINK(\"http://evil\")'")
        conn.commit()
    resp = client.get("/api/platform/reports/export", params={"report_type": "grievances"}, headers=officer_h)
    assert resp.status_code == 200
    assert "'=HYPERLINK" in resp.text
