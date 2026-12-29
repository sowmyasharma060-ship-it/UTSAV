import asyncio
import json

import pytest
import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

import geo_safety
import gis
import main
import simulations

client = TestClient(main.app)

ROUTE_GEOMETRY = {
    "type": "LineString",
    "coordinates": [[75.56, 13.92], [75.57, 13.93]],
}


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return self.payload


class FakeHttpClient:
    def __init__(self, *, timeout=None):
        self.timeout = timeout
        self.url = None
        self.params = None
        self.data = None
        self.headers = None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def get(self, url, *, params, headers):
        self.url, self.params, self.headers = url, params, headers
        return FakeResponse(
            {
                "code": "Ok",
                "routes": [
                    {
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[75.56, 13.92], [75.57, 13.93]],
                        },
                        "distance": 1200,
                        "duration": 240,
                        "legs": [
                            {
                                "steps": [
                                    {"name": "Nehru Road"},
                                    {"name": "B.H. Road"},
                                    {"name": "Nehru Road"},
                                ]
                            }
                        ],
                    }
                ],
            }
        )

    async def post(self, url, *, data, headers):
        self.url, self.data, self.headers = url, data, headers
        return FakeResponse(
            {
                "elements": [
                    {
                        "type": "node",
                        "id": 4,
                        "lat": 13.92,
                        "lon": 75.56,
                        "tags": {"amenity": "hospital", "name": "Real OSM Hospital"},
                    }
                ]
            }
        )


class OfflineHttpClient:
    def __init__(self, *, timeout=None):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def post(self, *args, **kwargs):
        raise httpx.ConnectError("provider offline")

    async def get(self, *args, **kwargs):
        raise httpx.ConnectError("provider offline")


class FakeRows:
    def __init__(self, rows):
        self.rows = rows

    def fetchall(self):
        return self.rows

    def fetchone(self):
        return self.rows[0] if self.rows else None


class FakeSimulationConnection:
    def __init__(self, distance_m=0):
        self.distance_m = distance_m
        self.statements = []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return None

    def cursor(self):
        return self

    def execute(self, statement, params=None):
        self.statements.append((statement, params))
        if "live_features" in statement:
            return FakeRows([])
        if "mescom_verified" in statement:
            return FakeRows([])
        if "SELECT ROUND(ST_Distance" in statement:
            return FakeRows([(self.distance_m,)])
        if "DELETE FROM simulation_runs" in statement:
            return FakeRows([("sim-1",)])
        if "DELETE FROM gis_features" in statement:
            return FakeRows([])
        return FakeRows([])


def test_osm_parser_preserves_real_tags_and_coordinates():
    feature = gis._feature_from_osm(
        {
            "type": "node",
            "id": 7,
            "lat": 13.92,
            "lon": 75.56,
            "tags": {"amenity": "school", "name": "Mapped School"},
        }
    )

    assert feature["id"] == "osm-node-7"
    assert feature["geometry"] == {"type": "Point", "coordinates": [75.56, 13.92]}
    assert feature["properties"]["name"] == "Mapped School"
    assert feature["properties"]["category"] == "school"
    assert gis._feature_from_osm({"type": "node", "id": 9, "tags": {}}) is None


def test_osm_parser_separates_mosques_and_sensitive_religious_sites():
    mosque = gis._feature_from_osm(
        {
            "type": "way",
            "id": 12,
            "center": {"lat": 13.92, "lon": 75.56},
            "tags": {"amenity": "place_of_worship", "religion": "muslim"},
        }
    )
    religious_site = gis._feature_from_osm(
        {
            "type": "node",
            "id": 13,
            "lat": 13.93,
            "lon": 75.57,
            "tags": {"amenity": "place_of_worship", "religion": "hindu"},
        }
    )

    assert mosque["properties"]["category"] == "mosque"
    assert mosque["geometry"] == {"type": "Point", "coordinates": [75.56, 13.92]}
    assert religious_site["properties"]["category"] == "religious_site"


def test_sensitive_zone_check_uses_postgis_100_metre_buffer(monkeypatch):
    class FakeConnection:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return None

        def execute(self, query, params):
            assert "ST_DWithin" in query
            assert params[1] == 100

            class Result:
                @staticmethod
                def fetchall():
                    return [("osm-node-12", "Mapped Mosque", "mosque", 42.5)]

            return Result()

    monkeypatch.setenv("DATABASE_URL", "postgresql://test")
    monkeypatch.setattr(
        geo_safety.psycopg,
        "connect",
        lambda *args, **kwargs: FakeConnection(),
    )

    result = geo_safety.check_sensitive_zones(ROUTE_GEOMETRY)

    assert result["status"] == "alert"
    assert result["zones"][0]["distance_m"] == 42.5
    assert "DJ/SOUND MUST BE OFF" in result["message"]


def test_live_osm_uses_overpass_and_marks_live_source(monkeypatch):
    fake_client = FakeHttpClient()
    monkeypatch.setattr(gis.httpx, "AsyncClient", lambda **kwargs: fake_client)
    monkeypatch.setattr(gis, "_cached_redis_response", lambda: None)
    monkeypatch.setattr(gis, "_database_osm_fallback", lambda: None)
    monkeypatch.setattr(gis, "_redis_client", lambda: None)
    monkeypatch.setenv("OVERPASS_URL", "https://overpass.example/query")

    response = asyncio.run(gis.get_live_osm())

    assert response["data_source"] == "live_osm_api"
    assert response["cached"] is False
    assert response["features"][0]["properties"]["name"] == "Real OSM Hospital"
    assert "13.88,75.52,13.98,75.63" in fake_client.data["data"]
    assert "amenity" in fake_client.data["data"]

def test_live_osm_uses_explicitly_labelled_database_fallback(monkeypatch):
    fallback = {
        "type": "FeatureCollection",
        "features": [],
        "data_source": "cached_osm",
        "cached": True,
        "fetched_at": "2026-12-29T00:00:00+00:00",
    }
    monkeypatch.setattr(gis.httpx, "AsyncClient", OfflineHttpClient)
    monkeypatch.setattr(gis, "_cached_redis_response", lambda: None)
    monkeypatch.setattr(gis, "_database_osm_fallback", lambda: fallback)
    monkeypatch.setattr(gis, "_redis_client", lambda: None)

    response = asyncio.run(gis.get_live_osm())

    assert response["data_source"] == "cached_osm"
    assert response["cached"] is True


def test_live_osm_fails_explicitly_without_live_or_cached_data(monkeypatch):
    monkeypatch.setattr(gis.httpx, "AsyncClient", OfflineHttpClient)
    monkeypatch.setattr(gis, "_cached_redis_response", lambda: None)
    monkeypatch.setattr(gis, "_database_osm_fallback", lambda: None)

    with pytest.raises(gis.HTTPException) as error:
        asyncio.run(gis.get_live_osm())

    assert error.value.status_code == 503
    assert "no cached GIS data exists" in error.value.detail


def test_route_uses_osrm_and_returns_real_geojson(monkeypatch):
    fake_client = FakeHttpClient()
    monkeypatch.setattr(gis.httpx, "AsyncClient", lambda **kwargs: fake_client)
    request = gis.RouteRequest(
        start={"lat": 13.92, "lon": 75.56},
        end={"lat": 13.93, "lon": 75.57},
    )

    response = asyncio.run(gis.fetch_snapped_route(request))

    assert response["data_source"] == "osrm"
    assert response["distance_m"] == 1200
    assert response["geometry"]["type"] == "LineString"
    assert response["step_names"] == ["Nehru Road", "B.H. Road"]
    assert fake_client.url.endswith("/75.560000,13.920000;75.570000,13.930000")
    assert fake_client.params["geometries"] == "geojson"
    assert fake_client.params["steps"] == "true"

def test_route_does_not_substitute_a_straight_line_when_osrm_is_down(monkeypatch):
    monkeypatch.setattr(gis.httpx, "AsyncClient", OfflineHttpClient)
    request = gis.RouteRequest(
        start={"lat": 13.92, "lon": 75.56},
        end={"lat": 13.93, "lon": 75.57},
    )

    with pytest.raises(gis.HTTPException) as error:
        asyncio.run(gis.fetch_snapped_route(request))

    assert error.value.status_code == 502
    assert "No straight-line route was substituted" in error.value.detail


def test_route_rejects_coordinates_outside_declared_service_area():
    with pytest.raises(ValidationError):
        gis.RouteRequest(
            start={"lat": 13.92, "lon": 75.56},
            end={"lat": 14.1, "lon": 75.57},
        )

def test_route_rejects_identical_start_and_end():
    with pytest.raises(ValidationError):
        gis.RouteRequest(
            start={"lat": 13.92, "lon": 75.56},
            end={"lat": 13.92, "lon": 75.56},
        )


def test_snap_route_endpoint_exposes_provider_result(monkeypatch):
    async def fake_route(request):
        return {
            "geometry": {"type": "LineString", "coordinates": [[75.56, 13.92], [75.57, 13.93]]},
            "distance_m": 1200,
            "duration_s": 240,
            "data_source": "osrm",
        }

    monkeypatch.setattr(gis, "fetch_snapped_route", fake_route)
    response = client.post(
        "/api/gis/snap-route",
        json={
            "start": {"lat": 13.92, "lon": 75.56},
            "end": {"lat": 13.93, "lon": 75.57},
        },
    )

    assert response.status_code == 200
    assert response.json()["data_source"] == "osrm"
    assert response.json()["geometry"]["type"] == "LineString"


def test_simulation_spatial_query_receives_live_osm_features():
    feature = {
        "id": "osm-node-4",
        "geometry": {"type": "Point", "coordinates": [75.56, 13.92]},
        "properties": {"name": "Real OSM Hospital", "category": "hospital"},
    }

    class FakeConnection:
        params = None

        def execute(self, query, params):
            self.params = params

            class Result:
                @staticmethod
                def fetchall():
                    return [("osm-node-4", "Real OSM Hospital", "hospital", 12.5)]

            return Result()

    connection = FakeConnection()
    nearby = simulations._near_route_features(
        connection,
        {"type": "LineString", "coordinates": [[75.56, 13.92], [75.57, 13.93]]},
        [feature],
    )

    assert json.loads(connection.params[1]) == [feature]
    assert nearby == [
        {
            "id": "osm-node-4",
            "name": "Real OSM Hospital",
            "category": "hospital",
            "distance_m": 12.5,
        }
    ]

def test_simulation_run_uses_live_route_and_marks_persisted_record_isolated(monkeypatch):
    route = {
        "geometry": ROUTE_GEOMETRY,
        "distance_m": 1200,
        "duration_s": 240,
        "data_source": "osrm",
    }
    osm = {
        "features": [],
        "data_source": "live_osm_api",
        "cached": False,
    }
    connection = FakeSimulationConnection()

    async def fake_route(_request):
        return route

    async def fake_osm():
        return osm

    monkeypatch.setattr(simulations, "fetch_snapped_route", fake_route)
    monkeypatch.setattr(simulations, "get_live_osm", fake_osm)
    monkeypatch.setattr(simulations, "_db_connection", lambda: connection)

    response = client.post(
        "/api/simulation/runs",
        json={
            "pandal_name": "Sample event",
            "idol_height_m": 3.5,
            "trailer_height_m": 1.5,
            "start": {"lat": 13.92, "lon": 75.56},
            "end": {"lat": 13.93, "lon": 75.57},
        },
    )

    assert response.status_code == 200
    assert response.json()["is_simulation"] is True
    assert response.json()["hazard_assessment"] == "unknown_no_verified_hazard_data"
    insert_query, insert_params = connection.statements[0]
    assert "INSERT INTO simulation_runs" in insert_query
    assert "is_simulation" in insert_query
    assert insert_params[-1] == "live_osm_api"


def test_off_route_ping_is_persisted_and_broadcast_as_simulation_alert(monkeypatch):
    connection = FakeSimulationConnection(distance_m=70)
    broadcasts = []

    async def fake_broadcast(run_id, event):
        broadcasts.append((run_id, event))

    monkeypatch.setattr(simulations, "_db_connection", lambda: connection)
    monkeypatch.setattr(simulations.events, "broadcast", fake_broadcast)

    response = client.post(
        "/api/simulation/runs/sim-1/pings",
        json={"lat": 13.92, "lon": 75.56},
    )

    assert response.status_code == 200
    assert response.json()["off_route"] is True
    assert "INSERT INTO simulation_pings" in connection.statements[-1][0]
    assert connection.statements[-1][1][-1] is True
    assert broadcasts[0][1]["type"] == "OFF_ROUTE_ALERT"
    assert broadcasts[0][1]["is_simulation"] is True


def test_reset_deletes_only_rows_marked_as_simulation(monkeypatch):
    statements = []

    class FakeCursor:
        def __init__(self, rows):
            self.rows = rows

        def fetchall(self):
            return self.rows

    class FakeConnection:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return None

        def execute(self, statement, params=None):
            statements.append(statement)
            return FakeCursor([("sim-1",)])

    monkeypatch.setattr(simulations, "_db_connection", FakeConnection)
    response = client.post("/api/simulation/reset")

    assert response.status_code == 200
    assert response.json()["operational_records_changed"] == 0
    assert len(statements) == 3
    assert all("WHERE is_simulation IS TRUE" in query for query in statements)
    assert all(
        "applications" not in query and "incidents" not in query
        for query in statements
    )
