import json
import logging
import math
import uuid
from collections import defaultdict

import psycopg
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, model_validator

from gis import Coordinate, RouteRequest, fetch_snapped_route, get_live_osm

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/simulation", tags=["simulation"])
OFF_ROUTE_THRESHOLD_M = 50


class SimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pandal_name: str = Field(min_length=1, max_length=120)
    idol_height_m: float = Field(gt=0, le=30)
    trailer_height_m: float = Field(ge=0, le=15)
    start: Coordinate
    end: Coordinate

    @model_validator(mode="after")
    def distinct_route_points(self):
        if self.start == self.end:
            raise ValueError("Start and destination must be different points")
        return self


class PingRequest(Coordinate):
    pass


class SimulationEvents:
    def __init__(self):
        self.connections: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, run_id: str, websocket: WebSocket):
        await websocket.accept()
        self.connections[run_id].add(websocket)

    def disconnect(self, run_id: str, websocket: WebSocket):
        self.connections[run_id].discard(websocket)
        if not self.connections[run_id]:
            self.connections.pop(run_id, None)

    async def broadcast(self, run_id: str, event: dict):
        stale = []
        for websocket in self.connections.get(run_id, set()):
            try:
                await websocket.send_json(event)
            except (RuntimeError, WebSocketDisconnect):
                stale.append(websocket)
        for websocket in stale:
            self.disconnect(run_id, websocket)


events = SimulationEvents()


def _db_connection():
    try:
        import os

        return psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=3)
    except (KeyError, psycopg.Error, OSError) as error:
        logger.error("PostGIS is unavailable for simulation", exc_info=True)
        raise HTTPException(
            status_code=503,
            detail="PostGIS is required to save and assess a simulation.",
        ) from error


def _near_route_features(connection, geometry: dict, features: list[dict]) -> list[dict]:
    rows = connection.execute(
        """
        WITH route AS (
            SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography AS geom
        ),
        live_features AS (
            SELECT
                feature->>'id' AS id,
                feature->'properties'->>'name' AS name,
                feature->'properties'->>'category' AS category,
                ST_SetSRID(
                    ST_GeomFromGeoJSON((feature->'geometry')::text), 4326
                )::geography AS geom
            FROM jsonb_array_elements(%s::jsonb) AS features(feature)
        )
        SELECT live_features.id, live_features.name, live_features.category,
               ROUND(ST_Distance(live_features.geom, route.geom)::numeric, 1)
        FROM live_features CROSS JOIN route
        WHERE ST_DWithin(live_features.geom, route.geom, 150)
        ORDER BY ST_Distance(live_features.geom, route.geom)
        LIMIT 100
        """,
        (json.dumps(geometry), json.dumps(features)),
    ).fetchall()
    return [
        {"id": row[0], "name": row[1], "category": row[2], "distance_m": float(row[3])}
        for row in rows
    ]


def _verified_hazards(connection, geometry: dict) -> list[dict]:
    rows = connection.execute(
        """
        SELECT id, name, category, properties->>'clearance_m',
               ROUND(ST_Distance(
                   geom::geography,
                   ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography
               )::numeric, 1)
        FROM gis_features
        WHERE is_simulation IS FALSE
          AND source = 'mescom_verified'
          AND category = 'wire_hazard'
          AND ST_DWithin(
              geom::geography,
              ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography,
              15
          )
        ORDER BY ST_Distance(
            geom::geography,
            ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography
        )
        """,
        (json.dumps(geometry), json.dumps(geometry), json.dumps(geometry)),
    ).fetchall()
    return [
        {
            "id": row[0],
            "name": row[1],
            "category": row[2],
            "clearance_m": float(row[3]) if row[3] is not None else None,
            "distance_m": float(row[4]),
        }
        for row in rows
    ]


@router.post("/runs")
async def run_simulation(request: SimulationRequest):
    route_request = RouteRequest(
        start=request.start,
        end=request.end,
    )
    route = await fetch_snapped_route(route_request)
    osm = await get_live_osm()
    run_id = str(uuid.uuid4())

    with _db_connection() as connection:
        cursor = connection.cursor()
        cursor.execute(
            """
            INSERT INTO simulation_runs
                (id, pandal_name, idol_height_m, trailer_height_m,
                 route_geom, route_geojson, route_distance_m, route_duration_s,
                 route_source, osm_source, is_simulation)
            VALUES
                (%s, %s, %s, %s,
                 ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), %s::jsonb, %s, %s,
                 %s, %s, TRUE)
            """,
            (
                run_id,
                request.pandal_name.strip(),
                request.idol_height_m,
                request.trailer_height_m,
                json.dumps(route["geometry"]),
                json.dumps(route["geometry"]),
                route["distance_m"],
                route["duration_s"],
                route["data_source"],
                osm["data_source"],
            ),
        )
        nearby = _near_route_features(cursor, route["geometry"], osm["features"])
        hazards = _verified_hazards(cursor, route["geometry"])

    return {
        "run_id": run_id,
        "is_simulation": True,
        "label": "SIMULATED RUN",
        "route": route,
        "osm_data_source": osm["data_source"],
        "osm_cached": osm["cached"],
        "nearby_osm_features": nearby,
        "hazard_assessment": (
            "hazards_found" if hazards else "unknown_no_verified_hazard_data"
        ),
        "verified_hazards": hazards,
        "safety_notice": (
            "Potentially conflicting verified hazards require officer review."
            if hazards
            else "No verified MESCOM hazard data is available; this route is not certified safe."
        ),
    }


@router.post("/runs/{run_id}/pings")
async def record_ping(run_id: str, request: PingRequest):
    with _db_connection() as connection:
        row = connection.execute(
            """
            SELECT ROUND(ST_Distance(
                route_geom::geography,
                ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
            )::numeric, 1)
            FROM simulation_runs
            WHERE id = %s AND is_simulation IS TRUE
            """,
            (request.lon, request.lat, run_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Simulation run not found")
        distance_m = float(row[0])
        off_route = math.isfinite(distance_m) and distance_m > OFF_ROUTE_THRESHOLD_M
        connection.execute(
            """
            INSERT INTO simulation_pings (run_id, geom, distance_m, off_route, is_simulation)
            VALUES (%s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, TRUE)
            """,
            (run_id, request.lon, request.lat, distance_m, off_route),
        )

    result = {
        "run_id": run_id,
        "distance_from_route_m": distance_m,
        "off_route": off_route,
        "threshold_m": OFF_ROUTE_THRESHOLD_M,
    }
    if off_route:
        await events.broadcast(
            run_id,
            {
                "type": "OFF_ROUTE_ALERT",
                "is_simulation": True,
                **result,
                "message": "Simulation GPS point is more than 50 m from its planned route.",
            },
        )
    return result


@router.post("/reset")
def reset_simulation():
    with _db_connection() as connection:
        run_rows = connection.execute(
            "DELETE FROM simulation_runs WHERE is_simulation IS TRUE RETURNING id"
        ).fetchall()
        noise_rows = connection.execute(
            "DELETE FROM noise_violations WHERE is_simulation IS TRUE RETURNING id"
        ).fetchall()
        feature_rows = connection.execute(
            "DELETE FROM gis_features WHERE is_simulation IS TRUE RETURNING id"
        ).fetchall()
    return {
        "deleted_simulation_runs": len(run_rows),
        "deleted_simulation_noise_violations": len(noise_rows),
        "deleted_simulation_reference_features": len(feature_rows),
        "operational_records_changed": 0,
    }


@router.websocket("/runs/{run_id}/events")
async def simulation_events(websocket: WebSocket, run_id: str):
    try:
        with _db_connection() as connection:
            exists = connection.execute(
                "SELECT 1 FROM simulation_runs WHERE id = %s AND is_simulation IS TRUE",
                (run_id,),
            ).fetchone()
    except HTTPException:
        await websocket.close(code=1013, reason="Simulation service unavailable")
        return
    if not exists:
        await websocket.close(code=4404, reason="Simulation run not found")
        return

    await events.connect(run_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        events.disconnect(run_id, websocket)
