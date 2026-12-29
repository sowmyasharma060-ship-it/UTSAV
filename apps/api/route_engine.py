"""Real-time Module 3 routing engine: road restrictions, OSM facility checks,
auto-computed OSRM alternative routes, route sharing, and GeoJSON export."""

import json
import logging
import math
import os
import uuid
from contextlib import contextmanager
from datetime import datetime
from typing import Literal

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from psycopg.types.json import Jsonb

from auth import require_roles, require_user, write_audit_log
from geo_safety import check_sensitive_zones
from gis import Coordinate, RouteRequest, SOUTH, NORTH, WEST, EAST, fetch_snapped_route
from operations import events as ops_events

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/platform", tags=["routes & restrictions"])


@contextmanager
def _db():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="Database is not configured.")
    with psycopg.connect(database_url, connect_timeout=4) as connection:
        yield connection


def _create_alert(connection, alert_type: str, severity: str, title: str, message: str, entity_type: str = "", entity_id: str = "") -> dict:
    alert_id = str(uuid.uuid4())
    connection.execute(
        """
        INSERT INTO alerts (id, alert_type, severity, title, message, entity_type, entity_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (alert_id, alert_type, severity, title, message, entity_type, entity_id),
    )
    return {
        "id": alert_id,
        "type": alert_type,
        "severity": severity,
        "title": title,
        "message": message,
        "entity_type": entity_type,
        "entity_id": entity_id,
    }


def check_road_restrictions(connection, geometry: dict) -> list[dict]:
    rows = connection.execute(
        """
        WITH route AS (
            SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography AS geom
        )
        SELECT r.id, r.title, r.restriction_type, r.severity, r.description,
               r.radius_m, r.clearance_m, r.lat, r.lon,
               ROUND(ST_Distance(r.geom::geography, route.geom)::numeric, 1) AS dist_m
        FROM road_restrictions r CROSS JOIN route
        WHERE r.is_active IS TRUE
          AND ST_DWithin(r.geom::geography, route.geom, r.radius_m)
        ORDER BY dist_m ASC
        LIMIT 50
        """,
        (json.dumps(geometry),),
    ).fetchall()
    return [
        {
            "id": r[0],
            "title": r[1],
            "restriction_type": r[2],
            "severity": r[3],
            "description": r[4],
            "radius_m": float(r[5]),
            "clearance_m": float(r[6]) if r[6] is not None else None,
            "lat": r[7],
            "lon": r[8],
            "distance_m": float(r[9]),
        }
        for r in rows
    ]


def check_nearby_facilities(connection, geometry: dict, radius_m: float = 200.0) -> list[dict]:
    rows = connection.execute(
        """
        WITH route AS (
            SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography AS geom
        )
        SELECT f.id, f.name, f.category,
               ROUND(ST_Distance(f.geom::geography, route.geom)::numeric, 1) AS dist_m
        FROM gis_features f CROSS JOIN route
        WHERE f.is_simulation IS FALSE
          AND f.source IN ('openstreetmap', 'kgis_verified')
          AND f.category IN ('hospital', 'school', 'police_station')
          AND ST_DWithin(f.geom::geography, route.geom, %s)
        ORDER BY dist_m ASC
        LIMIT 30
        """,
        (json.dumps(geometry), radius_m),
    ).fetchall()
    return [
        {"id": r[0], "name": r[1], "category": r[2], "distance_m": float(r[3])}
        for r in rows
    ]


def check_corridor_overlaps(connection, geometry: dict, exclude_id: str | None = None) -> list[dict]:
    if exclude_id:
        rows = connection.execute(
            """
            SELECT pr.id, p.official_number, p.name, pr.scheduled_start
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.status <> 'completed' AND pr.id <> %s
              AND ST_Intersects(pr.route_geom, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
            LIMIT 20
            """,
            (exclude_id, json.dumps(geometry)),
        ).fetchall()
    else:
        rows = connection.execute(
            """
            SELECT pr.id, p.official_number, p.name, pr.scheduled_start
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.status <> 'completed'
              AND ST_Intersects(pr.route_geom, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
            LIMIT 20
            """,
            (json.dumps(geometry),),
        ).fetchall()
    return [
        {
            "procession_id": r[0],
            "official_number": r[1],
            "pandal_name": r[2],
            "scheduled_start": r[3].isoformat() if r[3] else None,
        }
        for r in rows
    ]


def analyze_route_full(connection, geometry: dict, exclude_id: str | None = None) -> dict:
    sensitive = check_sensitive_zones(geometry)
    restrictions = check_road_restrictions(connection, geometry)
    facilities = check_nearby_facilities(connection, geometry, 200.0)
    overlaps = check_corridor_overlaps(connection, geometry, exclude_id)
    congestion_note = (
        f"Intersects {len(overlaps)} active procession corridor(s) — stagger departure times."
        if overlaps
        else "No active corridor overlap detected."
    )
    return {
        "sensitive_zone_check": sensitive,
        "road_restrictions": restrictions,
        "nearby_facilities": facilities,
        "overlapping_corridors": overlaps,
        "congestion_note": congestion_note,
    }


def _offset_detour_point(start: Coordinate, end: Coordinate, obstacle_lat: float, obstacle_lon: float, offset_m: float, side: int) -> Coordinate | None:
    dx = end.lon - start.lon
    dy = end.lat - start.lat
    length = math.hypot(dx, dy)
    if length < 1e-6:
        return None
    perp_lat = (-dx / length) * side
    perp_lon = (dy / length) * side
    lat_deg = offset_m / 111_320.0
    lon_deg = offset_m / (111_320.0 * max(0.2, math.cos(math.radians(obstacle_lat))))
    cand_lat = obstacle_lat + perp_lat * lat_deg
    cand_lon = obstacle_lon + perp_lon * lon_deg
    if not (SOUTH <= cand_lat <= NORTH and WEST <= cand_lon <= EAST):
        return None
    return Coordinate(lat=round(cand_lat, 6), lon=round(cand_lon, 6))


# ============================================================
# Road Restrictions Endpoints
# ============================================================

class RoadRestrictionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=2, max_length=160)
    restriction_type: Literal["closure", "one_way", "barricade", "heavy_vehicle_ban", "height_limit", "construction"]
    severity: Literal["info", "warning", "critical"] = "warning"
    description: str = Field(default="", max_length=1000)
    radius_m: float = Field(default=80.0, ge=10.0, le=1000.0)
    clearance_m: float | None = Field(default=None, ge=1.0, le=20.0)
    lat: float = Field(ge=SOUTH, le=NORTH)
    lon: float = Field(ge=WEST, le=EAST)
    active_from: datetime | None = None
    active_to: datetime | None = None


class RoadRestrictionToggle(BaseModel):
    model_config = ConfigDict(extra="forbid")

    is_active: bool


@router.get("/road-restrictions")
def list_road_restrictions(active_only: bool = False):
    sql = """
        SELECT id, title, restriction_type, severity, description, radius_m, clearance_m,
               lat, lon, active_from, active_to, is_active, created_by, created_at
        FROM road_restrictions
    """
    if active_only:
        sql += " WHERE is_active IS TRUE"
    sql += " ORDER BY is_active DESC, created_at DESC LIMIT 200"
    with _db() as connection:
        rows = connection.execute(sql).fetchall()
    return {
        "restrictions": [
            {
                "id": r[0],
                "title": r[1],
                "restriction_type": r[2],
                "severity": r[3],
                "description": r[4],
                "radius_m": float(r[5]),
                "clearance_m": float(r[6]) if r[6] is not None else None,
                "lat": r[7],
                "lon": r[8],
                "active_from": r[9].isoformat() if r[9] else None,
                "active_to": r[10].isoformat() if r[10] else None,
                "is_active": r[11],
                "created_by": r[12],
                "created_at": r[13].isoformat(),
            }
            for r in rows
        ]
    }


@router.post("/road-restrictions", status_code=201)
async def create_road_restriction(body: RoadRestrictionCreate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    rid = f"rst-{uuid.uuid4()}"
    with _db() as connection:
        connection.execute(
            """
            INSERT INTO road_restrictions (
                id, title, restriction_type, severity, description, radius_m, clearance_m,
                lat, lon, geom, active_from, active_to, is_active, created_by
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, TRUE, %s)
            """,
            (
                rid,
                body.title.strip(),
                body.restriction_type,
                body.severity,
                body.description.strip(),
                body.radius_m,
                body.clearance_m,
                body.lat,
                body.lon,
                body.lon,
                body.lat,
                body.active_from,
                body.active_to,
                user["full_name"],
            ),
        )
        write_audit_log(connection, user, "ROAD_RESTRICTION_CREATED", "road_restriction", rid, {"title": body.title, "type": body.restriction_type})
        alert = _create_alert(
            connection,
            "ROAD_RESTRICTION_ADDED",
            body.severity,
            f"Road Restriction: {body.title.strip()}",
            f"{body.restriction_type.replace('_', ' ').title()} ({int(body.radius_m)} m radius) added by {user['full_name']}.",
            "road_restriction",
            rid,
        )
        connection.commit()
    await ops_events.broadcast(alert)
    return {"id": rid, "title": body.title.strip(), "is_active": True}


@router.patch("/road-restrictions/{restriction_id}")
async def toggle_road_restriction(restriction_id: str, body: RoadRestrictionToggle, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            "UPDATE road_restrictions SET is_active = %s WHERE id = %s RETURNING title",
            (body.is_active, restriction_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Road restriction not found.")
        write_audit_log(connection, user, "ROAD_RESTRICTION_UPDATED", "road_restriction", restriction_id, {"is_active": body.is_active})
        connection.commit()
    await ops_events.broadcast({"type": "ROAD_RESTRICTION_UPDATED", "title": row[0], "message": f"Restriction marked {'active' if body.is_active else 'cleared'}."})
    return {"id": restriction_id, "is_active": body.is_active}


# ============================================================
# Real-time Route Analysis & Auto Alternative Route Suggestion
# ============================================================

class RouteAnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: Coordinate
    stops: list[Coordinate] = Field(default_factory=list, max_length=5)
    end: Coordinate
    avoid_lat: float | None = None
    avoid_lon: float | None = None
    procession_id: str | None = None


@router.post("/processions/analyze")
async def analyze_route_endpoint(body: RouteAnalyzeRequest):
    snapped = await fetch_snapped_route(RouteRequest(start=body.start, stops=body.stops, end=body.end))
    with _db() as connection:
        analysis = analyze_route_full(connection, snapped["geometry"], body.procession_id)
    return {
        "geometry": snapped["geometry"],
        "distance_m": snapped["distance_m"],
        "duration_s": snapped["duration_s"],
        "estimated_duration_min": max(15, round(snapped["distance_m"] / 50.0)),
        "step_names": snapped.get("step_names", []),
        **analysis,
    }


@router.post("/processions/suggest-alternative")
async def suggest_alternative_route(body: RouteAnalyzeRequest):
    """Computes offset perpendicular detour candidates via OSRM and selects the cleanest route."""
    avoid_lat = body.avoid_lat if body.avoid_lat is not None else (body.start.lat + body.end.lat) / 2
    avoid_lon = body.avoid_lon if body.avoid_lon is not None else (body.start.lon + body.end.lon) / 2

    candidates = []
    for side in (1, -1):
        for offset_m in (400, 750):
            detour = _offset_detour_point(body.start, body.end, avoid_lat, avoid_lon, offset_m, side)
            if not detour:
                continue
            try:
                snapped = await fetch_snapped_route(RouteRequest(start=body.start, stops=[detour], end=body.end))
            except HTTPException:
                continue
            with _db() as connection:
                analysis = analyze_route_full(connection, snapped["geometry"], body.procession_id)
            score = (
                len(analysis["road_restrictions"]) * 100
                + len(analysis["sensitive_zone_check"]["zones"]) * 40
                + len(analysis["overlapping_corridors"]) * 20
                + snapped["distance_m"] / 1000.0
            )
            candidates.append(
                {
                    "score": round(score, 2),
                    "detour_waypoint": detour.model_dump(),
                    "side": "east/north" if side > 0 else "west/south",
                    "geometry": snapped["geometry"],
                    "distance_m": snapped["distance_m"],
                    "estimated_duration_min": max(15, round(snapped["distance_m"] / 50.0)),
                    "step_names": snapped.get("step_names", []),
                    **analysis,
                }
            )

    if not candidates:
        raise HTTPException(status_code=502, detail="Could not compute an alternate drivable route from OSRM.")
    candidates.sort(key=lambda c: c["score"])
    best = candidates[0]

    if body.procession_id:
        with _db() as connection:
            connection.execute(
                "UPDATE processions SET alt_route_geojson = %s, alt_route_notes = %s WHERE id = %s",
                (
                    Jsonb(best["geometry"]),
                    f"Auto-suggested {best['side']} detour ({round(best['distance_m'])} m, {len(best['road_restrictions'])} restriction(s), {len(best['sensitive_zone_check']['zones'])} sensitive zone(s)).",
                    body.procession_id,
                ),
            )
            connection.commit()

    return {
        "best_alternative": best,
        "candidates_evaluated": len(candidates),
    }


# ============================================================
# Route Sharing with Police Units & Departments + GeoJSON Export
# ============================================================

class RouteShareRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    departments: list[str] = Field(min_length=1, max_length=10)
    recipient_unit: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=1000)


class ProcessionStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["queued", "in_progress", "completed"]


@router.post("/processions/{procession_id}/share", status_code=201)
async def share_procession_route(procession_id: str, body: RouteShareRequest, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    created = []
    with _db() as connection:
        proc = connection.execute(
            """
            SELECT pr.id, p.official_number, p.name, pr.start_name, pr.end_name, pr.distance_m
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.id = %s
            """,
            (procession_id,),
        ).fetchone()
        if not proc:
            raise HTTPException(status_code=404, detail="Procession not found.")
        for dept in body.departments:
            sid = str(uuid.uuid4())
            connection.execute(
                """
                INSERT INTO route_shares (id, procession_id, recipient_unit, department, notes, shared_by)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (sid, procession_id, body.recipient_unit.strip(), dept.strip(), body.notes.strip(), user["full_name"]),
            )
            created.append({"id": sid, "department": dept.strip(), "recipient_unit": body.recipient_unit.strip()})
        write_audit_log(
            connection,
            user,
            "ROUTE_SHARED",
            "procession",
            procession_id,
            {"official_number": proc[1], "departments": body.departments, "unit": body.recipient_unit.strip()},
        )
        alert = _create_alert(
            connection,
            "ROUTE_SHARED",
            "info",
            f"Route Dispatched: {proc[1]}",
            f"{proc[2]} ({proc[3]} -> {proc[4]}) shared with {', '.join(body.departments)}"
            + (f" [{body.recipient_unit.strip()}]" if body.recipient_unit.strip() else ""),
            "procession",
            procession_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {"procession_id": procession_id, "shared": created}


@router.get("/processions/{procession_id}/shares")
def list_route_shares(procession_id: str):
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, recipient_unit, department, notes, shared_by, created_at
            FROM route_shares WHERE procession_id = %s ORDER BY created_at DESC
            """,
            (procession_id,),
        ).fetchall()
    return {
        "shares": [
            {
                "id": r[0],
                "recipient_unit": r[1],
                "department": r[2],
                "notes": r[3],
                "shared_by": r[4],
                "created_at": r[5].isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/processions/{procession_id}/geojson")
def export_procession_geojson(procession_id: str):
    with _db() as connection:
        row = connection.execute(
            """
            SELECT pr.id, p.official_number, p.name, pr.start_name, pr.end_name,
                   pr.scheduled_start, pr.estimated_duration_min, pr.distance_m,
                   pr.approval_status, pr.status, pr.has_dj,
                   ST_AsGeoJSON(pr.route_geom), pr.alt_route_geojson, pr.restriction_warnings
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.id = %s
            """,
            (procession_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Procession not found.")
    features = [
        {
            "type": "Feature",
            "id": row[0],
            "geometry": json.loads(row[11]),
            "properties": {
                "role": "primary_route",
                "official_number": row[1],
                "pandal_name": row[2],
                "start_name": row[3],
                "end_name": row[4],
                "scheduled_start": row[5].isoformat() if row[5] else None,
                "estimated_duration_min": row[6],
                "distance_m": row[7],
                "approval_status": row[8],
                "status": row[9],
                "has_dj": row[10],
                "restriction_warnings": row[13] or [],
            },
        }
    ]
    if row[12]:
        features.append(
            {
                "type": "Feature",
                "id": f"{row[0]}-alt",
                "geometry": row[12],
                "properties": {"role": "alternative_route", "official_number": row[1]},
            }
        )
    fc = {"type": "FeatureCollection", "features": features}
    return Response(
        content=json.dumps(fc, indent=2),
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="{row[1]}-route.geojson"'},
    )


@router.patch("/processions/{procession_id}/status")
async def update_procession_status(procession_id: str, body: ProcessionStatusUpdate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            """
            UPDATE processions SET status = %s WHERE id = %s
            RETURNING id, pandal_id
            """,
            (body.status, procession_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Procession not found.")
        write_audit_log(connection, user, "PROCESSION_STATUS_UPDATED", "procession", procession_id, {"status": body.status})
        connection.commit()
    await ops_events.broadcast(
        {
            "type": "PROCESSION_STATUS_UPDATED",
            "severity": "info",
            "title": "Procession Status Updated",
            "message": f"Procession moved to {body.status.replace('_', ' ')}.",
            "entity_id": procession_id,
        }
    )
    return {"id": procession_id, "status": body.status}
