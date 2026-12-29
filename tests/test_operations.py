import pytest
from fastapi.testclient import TestClient

import main
import operations

client = TestClient(main.app)


@pytest.fixture(autouse=True)
def _authenticated_staff():
    main.app.dependency_overrides[operations._require_staff] = lambda: {
        "id": "usr-test-officer",
        "email": "officer@test.demo",
        "full_name": "Test Officer",
        "role": "officer",
    }
    yield
    main.app.dependency_overrides.pop(operations._require_staff, None)


class FakeResult:
    def __init__(self, row=None, rows=None):
        self.row = row
        self.rows = rows or []

    def fetchone(self):
        return self.row

    def fetchall(self):
        return self.rows


class FakeConnection:
    def __init__(self, *, category_distance=None, clearance_statuses=None):
        self.statements = []
        self.category_distance = category_distance
        self.clearance_statuses = clearance_statuses or [
            ("police", "approved"),
            ("electricity_mescom", "approved"),
            ("fire", "approved"),
            ("municipal", "approved"),
        ]

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return None

    def execute(self, query, params=None):
        self.statements.append((query, params))
        if "MIN(ST_Distance" in query:
            return FakeResult((self.category_distance,))
        if "pandal_number_counters" in query:
            return FakeResult((7,))
        if "SELECT application.status, pandal.id" in query:
            return FakeResult(
                (
                    "pending",
                    "pandal-1",
                    "SMG-AB-0007",
                    "Ganapathi Pandal",
                    "A",
                    "Government",
                    False,
                    False,
                )
            )
        if "SELECT id, payload, signature" in query:
            return FakeResult()
        if "SELECT department, status FROM application_clearances" in query:
            return FakeResult(rows=self.clearance_statuses)
        if "SELECT id FROM pandals WHERE official_number" in query:
            return FakeResult(("pandal-1",))
        if "FROM police_forces" in query and "ST_Distance" in query:
            return FakeResult(("force-1", "KSRP Platoon 1", "KSRP", 42.0))
        if "WITH previous AS" in query:
            return FakeResult(("pandal-1", False, None, "SMG-AB-0007"))
        if "SELECT DISTINCT pandal.id" in query:
            return FakeResult(
                rows=[("pandal-1", "SMG-AB-0007", "Ganapathi Pandal", None)]
            )
        if "INSERT INTO noise_violations" in query:
            return FakeResult(("noise-1",))
        return FakeResult()


def register_payload(**overrides):
    payload = {
        "name": "Ganapathi Pandal",
        "committee_name": "Utsav Committee",
        "station_code": "AB",
        "location": {"lat": 13.93, "lon": 75.57},
        "category": "A",
        "category_confirmed": True,
        "expected_crowd": 3000,
        "past_incidents_count": 1,
        "past_fights_notes": "One past crowd dispute",
        "historical_troops_needed": 12,
        "land_type": "Government",
        "is_disputed": False,
        "landowner_noc_uploaded": False,
        "installation_date": "2027-08-20",
        "immersion_day_wave": "day_11",
        "custom_wave_label": "",
        "immersion_date": "2027-08-31",
        "has_dj": True,
        "registration_type": "registered",
    }
    payload.update(overrides)
    return payload


def test_category_suggestion_combines_crowd_history_and_proximity():
    assert operations._category_suggestion(10000, 0, None)[0] == "A"
    assert operations._category_suggestion(1000, 3, None)[0] == "A"
    assert operations._category_suggestion(1000, 0, 99.9)[0] == "A"
    assert operations._category_suggestion(2500, 0, None)[0] == "B"
    assert operations._category_suggestion(1000, 1, None)[0] == "B"
    assert operations._category_suggestion(1000, 0, 301)[0] == "C"


def test_registration_generates_station_sequence_and_four_clearance_lanes(monkeypatch):
    connection = FakeConnection(category_distance=55)
    monkeypatch.setattr(operations, "_db_connection", lambda: connection)

    response = client.post("/api/operations/pandals", json=register_payload())

    assert response.status_code == 201
    result = response.json()
    assert result["official_number"] == "SMG-AB-0007"
    assert result["suggested_category"] == "A"
    assert result["clearances"] == {
        "police": "pending",
        "electricity_mescom": "pending",
        "fire": "pending",
        "municipal": "pending",
    }
    assert sum("INSERT INTO application_clearances" in sql for sql, _ in connection.statements) == 4
    registration_sql = next(
        sql for sql, _ in connection.statements if "INSERT INTO pandals" in sql
    )
    assert "category_override_note" in registration_sql


def test_category_requires_officer_confirmation_and_override_reason(monkeypatch):
    connection = FakeConnection(category_distance=50)
    monkeypatch.setattr(operations, "_db_connection", lambda: connection)

    not_confirmed = client.post(
        "/api/operations/pandals",
        json=register_payload(category_confirmed=False),
    )
    override_without_note = client.post(
        "/api/operations/pandals",
        json=register_payload(category="C"),
    )

    assert not_confirmed.status_code == 400
    assert override_without_note.status_code == 422
    assert not any("INSERT INTO pandals" in sql for sql, _ in connection.statements)


def test_final_noc_reports_waiting_lane_and_blocks_disputed_land(monkeypatch):
    connection = FakeConnection(
        clearance_statuses=[
            ("police", "approved"),
            ("electricity_mescom", "pending"),
            ("fire", "approved"),
            ("municipal", "approved"),
        ]
    )
    monkeypatch.setattr(operations, "_db_connection", lambda: connection)

    waiting = client.post("/api/operations/applications/app-1/issue")

    assert waiting.status_code == 409
    assert waiting.json()["detail"] == "3/4 clearances done — waiting on MESCOM."


def test_sos_creates_critical_incident_and_returns_nearest_standby_unit(monkeypatch):
    connection = FakeConnection()
    broadcasts = []

    async def record_event(event):
        broadcasts.append(event)

    monkeypatch.setattr(operations, "_db_connection", lambda: connection)
    monkeypatch.setattr(operations.events, "broadcast", record_event)

    response = client.post(
        "/api/sos",
        json={
            "official_number": "SMG-AB-0007",
            "location": {"lat": 13.93, "lon": 75.57},
            "description": "Fight reported",
        },
    )

    assert response.status_code == 201
    assert response.json()["severity"] == "critical"
    assert response.json()["nearest_unit"]["unit_name"] == "KSRP Platoon 1"
    assert any("INSERT INTO incidents" in sql for sql, _ in connection.statements)
    assert broadcasts[0]["type"] == "SOS_CRITICAL"


def test_field_spot_upload_registers_number_and_alerts_control_room(monkeypatch):
    connection = FakeConnection()
    broadcasts = []

    async def save_photo(_photo):
        return "field-spots/test.jpg", "festival-media"

    async def record_event(event):
        broadcasts.append(event)

    monkeypatch.setattr(operations, "_store_photo", save_photo)
    monkeypatch.setattr(operations, "_db_connection", lambda: connection)
    monkeypatch.setattr(operations.events, "broadcast", record_event)

    response = client.post(
        "/api/operations/field-spots",
        data={
            "station_code": "AB",
            "lat": "13.93",
            "lon": "75.57",
            "description": "New setup at the roadside",
        },
        files={"photo": ("site.jpg", b"test-image", "image/jpeg")},
    )

    assert response.status_code == 201
    assert response.json()["official_number"] == "SMG-AB-0007"
    assert response.json()["registration_type"] == "unregistered_field_spot"
    assert any("unregistered_field_spot" in sql for sql, _ in connection.statements)
    assert broadcasts[0]["type"] == "UNREGISTERED_PANDAL_REPORTED"


def test_procession_ping_broadcasts_sensitive_zone_entry(monkeypatch):
    connection = FakeConnection()
    broadcasts = []

    def check_zone(_geometry):
        return {
            "status": "alert",
            "zones": [{"name": "Mapped Mosque", "distance_m": 50.0}],
        }

    async def record_event(event):
        broadcasts.append(event)

    monkeypatch.setattr(operations, "_db_connection", lambda: connection)
    monkeypatch.setattr(operations, "check_sensitive_zones", check_zone)
    monkeypatch.setattr(operations.events, "broadcast", record_event)

    response = client.post(
        "/api/processions/procession-1/ping",
        json={"lat": 13.93, "lon": 75.57},
    )

    assert response.status_code == 200
    assert response.json()["entered_sensitive_zone"] is True
    assert response.json()["official_number"] == "SMG-AB-0007"
    assert broadcasts[0]["type"] == "SENSITIVE_ZONE_ENTRY"
    assert broadcasts[0]["official_number"] == "SMG-AB-0007"
    assert "DJ/SOUND MUST BE OFF" in broadcasts[0]["message"]


def test_past_10pm_simulation_creates_isolated_noise_violation(monkeypatch):
    connection = FakeConnection()
    broadcasts = []

    async def record_event(event):
        broadcasts.append(event)

    monkeypatch.setattr(operations, "_db_connection", lambda: connection)
    monkeypatch.setattr(operations.events, "broadcast", record_event)

    response = client.post(
        "/api/operations/noise-monitor",
        json={"simulate_past_10pm": True},
    )

    assert response.status_code == 200
    assert response.json()["is_simulation"] is True
    assert response.json()["violations"][0]["official_number"] == "SMG-AB-0007"
    noise_insert = next(sql for sql, _ in connection.statements if "INSERT INTO noise_violations" in sql)
    params = next(params for sql, params in connection.statements if "INSERT INTO noise_violations" in sql)
    assert "ON CONFLICT DO NOTHING" in noise_insert
    assert params[-1] is True
    assert broadcasts[0]["type"] == "DJ_NOISE_VIOLATION"
