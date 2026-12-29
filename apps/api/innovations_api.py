"""PS-03 Team Innovations API:
3. Scan-the-Pandal Public QR Complaint (/report?pandal=ID, rate-limited)
4. "Me Too" Complaint Merging (100 m & 30 min PostGIS query + Officer Split)
1. Procession Watchdog (>50 m off-route & >10 min stopped + WebSocket alert)
2. Ambulance Access Check (61 real OSM hospitals + block window + detour)
A. Safe Passage (idol height + trailer height + safety margin vs overhead hazards)
D. Explainable Risk Score (itemized points breakdown)
"""

import json
import logging
import os
import time
import uuid
from collections import defaultdict, deque
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from psycopg.types.json import Jsonb

from auth import require_roles, require_user, write_audit_log
from gis import Coordinate, RouteRequest, SOUTH, NORTH, WEST, EAST, fetch_snapped_route
from operations import events as ops_events
from platform_api import _create_alert, _nearest_station_code, _upload_document

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/platform", tags=["innovations"])

WATCHDOG_OFF_ROUTE_M = 50.0
WATCHDOG_STOPPED_MINUTES = 10
WATCHDOG_STILL_RADIUS_M = 15.0
MERGE_RADIUS_M = 100.0
MERGE_WINDOW_MINUTES = 30
COMPLAINT_RATE_LIMIT = 8       # max complaints per IP per 5 min
COMPLAINT_RATE_WINDOW_S = 300

_rate_buckets: dict[str, deque] = defaultdict(deque)


@contextmanager
def _db():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="Database is not configured.")
    with psycopg.connect(database_url, connect_timeout=4) as connection:
        yield connection


def _check_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    bucket = _rate_buckets[client_ip]
    while bucket and now - bucket[0] > COMPLAINT_RATE_WINDOW_S:
        bucket.popleft()
    if len(bucket) >= COMPLAINT_RATE_LIMIT:
        raise HTTPException(
            status_code=429,
            detail="Too many complaints from this device. Please wait a few minutes.",
        )
    bucket.append(now)


def _priority_for_count(count: int, category: str) -> str:
    if category == "safety" or count >= 3:
        return "critical"
    if count >= 2 or category == "noise":
        return "high"
    return "medium"


# ============================================================
# Innovation #3: Scan-the-Pandal Public QR Info + Complaint
# Innovation #4: "Me Too" Complaint Merging + Officer Split
# ============================================================

@router.get("/public/pandal/{ref}")
def get_public_pandal_for_qr(ref: str):
    cleaned = ref.strip()
    with _db() as connection:
        row = connection.execute(
            """
            SELECT p.id, p.official_number, p.name, p.station_code, p.address,
                   ST_Y(p.geom), ST_X(p.geom), s.name
            FROM pandals p
            LEFT JOIN police_stations s ON s.code = p.station_code
            WHERE p.is_simulation IS FALSE
              AND (p.id = %s OR UPPER(p.official_number) = %s)
            LIMIT 1
            """,
            (cleaned, cleaned.upper()),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Pandal not found for this QR code.")
    return {
        "id": row[0],
        "official_number": row[1],
        "name": row[2],
        "station_code": row[3],
        "station_name": row[7] or row[3],
        "address": row[4],
        "lat": row[5],
        "lon": row[6],
    }


@router.post("/complaints", status_code=201)
async def submit_qr_complaint(
    request: Request,
    category: Annotated[Literal["noise", "traffic", "safety", "nuisance", "sanitation", "other"], Form()],
    pandal_id: Annotated[str | None, Form()] = None,
    description: Annotated[str, Form(max_length=1000)] = "",
    lat: Annotated[float | None, Form()] = None,
    lon: Annotated[float | None, Form()] = None,
    source: Annotated[str, Form(max_length=40)] = "qr_scan",
    photo: UploadFile | None = File(default=None),
):
    """Public rate-limited complaint endpoint powering Innovation #3 (QR scan)
    and Innovation #4 ('Me Too' auto-merge within 100 m & 30 min)."""
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)

    photo_key = None
    if photo and photo.filename:
        photo_key, _, _ = await _upload_document(photo, "complaints")

    year = datetime.now(timezone.utc).year
    grv_id = str(uuid.uuid4())
    merged = False
    incident_id = None
    report_count = 1
    severity = _priority_for_count(1, category)

    with _db() as connection:
        official_number = ""
        resolved_pandal_id = None
        station_code = None

        if pandal_id:
            p = connection.execute(
                """
                SELECT id, official_number, station_code, ST_Y(geom), ST_X(geom), name
                FROM pandals WHERE id = %s OR UPPER(official_number) = %s LIMIT 1
                """,
                (pandal_id.strip(), pandal_id.strip().upper()),
            ).fetchone()
            if p:
                resolved_pandal_id = p[0]
                official_number = p[1]
                station_code = p[2]
                if lat is None or lon is None:
                    lat, lon = p[3], p[4]

        if not station_code:
            station_code = _nearest_station_code(connection, lat, lon)

        if lat is None or lon is None:
            raise HTTPException(status_code=422, detail="Provide a pandal QR ID or GPS coordinates.")

        # Exact "Me Too" PostGIS merge query (same category, open, within 100 m & 30 min)
        existing_inc = connection.execute(
            """
            SELECT id, report_count, official_number
            FROM incidents
            WHERE incident_type = %s
              AND status IN ('new', 'acknowledged')
              AND is_simulation IS FALSE
              AND last_report_at > now() - make_interval(mins => %s)
              AND ST_DWithin(
                  geom::geography,
                  ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography,
                  %s
              )
            ORDER BY last_report_at DESC
            LIMIT 1
            FOR UPDATE
            """,
            (category, MERGE_WINDOW_MINUTES, lon, lat, MERGE_RADIUS_M),
        ).fetchone()

        label_desc = description.strip() or f"{category.replace('_', ' ').title()} reported via {'QR scan' if source == 'qr_scan' else 'public portal'}"

        if existing_inc:
            merged = True
            incident_id = existing_inc[0]
            report_count = int(existing_inc[1] or 1) + 1
            severity = _priority_for_count(report_count, category)
            connection.execute(
                """
                UPDATE incidents
                SET report_count = %s,
                    severity = %s,
                    last_report_at = now()
                WHERE id = %s
                """,
                (report_count, severity, incident_id),
            )
            alert_sev = "critical" if severity == "critical" else ("warning" if severity in ("high", "medium") else "info")
            alert = _create_alert(
                connection,
                "COMPLAINT_MERGED",
                alert_sev,
                f"Me Too Merged ({report_count} reports): {category.title()}",
                f"{report_count} nearby citizen reports merged into {official_number or 'incident'} within {int(MERGE_RADIUS_M)} m.",
                "incident",
                incident_id,
            )
        else:
            incident_id = str(uuid.uuid4())
            severity = _priority_for_count(1, category)
            connection.execute(
                """
                INSERT INTO incidents (
                    id, pandal_id, official_number, incident_type, severity,
                    status, description, geom, is_simulation, report_count, last_report_at
                )
                VALUES (
                    %s, %s, %s, %s, %s,
                    'new', %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE, 1, now()
                )
                """,
                (incident_id, resolved_pandal_id, official_number, category, severity, label_desc, lon, lat),
            )
            alert_sev = "critical" if severity == "critical" else ("warning" if severity in ("high", "medium") else "info")
            alert = _create_alert(
                connection,
                "QR_COMPLAINT_RECEIVED",
                alert_sev,
                f"New {category.title()} Report ({official_number or station_code})",
                label_desc,
                "incident",
                incident_id,
            )

        seq_row = connection.execute(
            """
            INSERT INTO grievance_counters (year, next_value) VALUES (%s, 2)
            ON CONFLICT (year) DO UPDATE SET next_value = grievance_counters.next_value + 1
            RETURNING next_value - 1
            """,
            (year,),
        ).fetchone()
        tracking_code = f"GRV-{year}-{int(seq_row[0]):04d}"

        connection.execute(
            """
            INSERT INTO grievances (
                id, tracking_code, category, auto_priority, ai_classification_note,
                station_code, pandal_id, description, reporter_name, reporter_phone,
                lat, lon, geom, photo_object_key, status, merged_incident_id, source
            )
            VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, %s, 'QR Citizen', '',
                %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                %s, 'submitted', %s, %s
            )
            """,
            (
                grv_id,
                tracking_code,
                category,
                severity,
                f"{'Merged into existing incident' if merged else 'Created new incident'} ({report_count} report(s)).",
                station_code,
                resolved_pandal_id,
                label_desc,
                lat,
                lon,
                lon,
                lat,
                photo_key,
                incident_id,
                source,
            ),
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {
        "complaint_id": grv_id,
        "tracking_code": tracking_code,
        "incident_id": incident_id,
        "merged": merged,
        "report_count": report_count,
        "severity": severity,
        "station_code": station_code,
        "official_number": official_number,
        "note": "A QR scan does not prove physical presence — an officer will verify.",
    }


@router.get("/incidents-enriched")
def list_enriched_incidents(user: dict = Depends(require_user)):
    """Incidents with Me-Too report count and attached individual complaints for Split control."""
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        inc_rows = connection.execute(
            """
            SELECT id, official_number, incident_type, severity, status, description,
                   ST_X(geom), ST_Y(geom), created_at, report_count, last_report_at
            FROM incidents
            WHERE status <> 'closed' AND is_simulation IS FALSE
            ORDER BY report_count DESC,
                     CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                     last_report_at DESC
            LIMIT 200
            """
        ).fetchall()
        grv_rows = connection.execute(
            """
            SELECT id, tracking_code, category, description, merged_incident_id, source, created_at, photo_object_key IS NOT NULL
            FROM grievances WHERE merged_incident_id IS NOT NULL ORDER BY created_at DESC
            """
        ).fetchall()

    attached: dict[str, list] = defaultdict(list)
    for g in grv_rows:
        attached[g[4]].append(
            {
                "id": g[0],
                "tracking_code": g[1],
                "category": g[2],
                "description": g[3],
                "source": g[5],
                "created_at": g[6].isoformat(),
                "has_photo": g[7],
            }
        )

    return {
        "incidents": [
            {
                "id": r[0],
                "official_number": r[1],
                "incident_type": r[2],
                "severity": r[3],
                "status": r[4],
                "description": r[5],
                "location": {"lon": r[6], "lat": r[7]},
                "created_at": r[8].isoformat(),
                "report_count": int(r[9] or 1),
                "last_report_at": r[10].isoformat() if r[10] else r[8].isoformat(),
                "reports": attached.get(r[0], []),
            }
            for r in inc_rows
        ]
    }


@router.post("/incidents/{incident_id}/split/{grievance_id}")
async def split_merged_complaint(incident_id: str, grievance_id: str, user: dict = Depends(require_user)):
    """Officer splits a wrongly merged citizen complaint into its own separate incident."""
    require_roles(user, ("admin", "officer"))
    new_inc_id = str(uuid.uuid4())
    with _db() as connection:
        grv = connection.execute(
            """
            SELECT id, category, description, pandal_id, lat, lon, tracking_code
            FROM grievances WHERE id = %s AND merged_incident_id = %s
            """,
            (grievance_id, incident_id),
        ).fetchone()
        if not grv:
            raise HTTPException(status_code=404, detail="Complaint is not attached to this incident.")
        off_num = ""
        if grv[3]:
            p = connection.execute("SELECT official_number FROM pandals WHERE id = %s", (grv[3],)).fetchone()
            off_num = p[0] if p else ""
        connection.execute(
            """
            INSERT INTO incidents (
                id, pandal_id, official_number, incident_type, severity,
                status, description, geom, is_simulation, report_count, last_report_at
            )
            VALUES (%s, %s, %s, %s, 'medium', 'new', %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE, 1, now())
            """,
            (new_inc_id, grv[3], off_num, grv[1], grv[2], grv[5], grv[4]),
        )
        connection.execute(
            "UPDATE grievances SET merged_incident_id = %s WHERE id = %s",
            (new_inc_id, grievance_id),
        )
        remaining = connection.execute(
            "SELECT GREATEST(1, report_count - 1) FROM incidents WHERE id = %s",
            (incident_id,),
        ).fetchone()[0]
        connection.execute(
            "UPDATE incidents SET report_count = %s, severity = %s WHERE id = %s",
            (remaining, _priority_for_count(int(remaining), grv[1]), incident_id),
        )
        write_audit_log(
            connection,
            user,
            "COMPLAINT_SPLIT",
            "incident",
            incident_id,
            {"grievance": grv[6], "new_incident_id": new_inc_id},
        )
        connection.commit()

    await ops_events.broadcast(
        {
            "type": "COMPLAINT_SPLIT",
            "severity": "info",
            "title": "Merged Complaint Split",
            "message": f"{grv[6]} detached into its own incident by {user['full_name']}.",
            "entity_id": new_inc_id,
        }
    )
    return {"original_incident_id": incident_id, "new_incident_id": new_inc_id, "remaining_reports": int(remaining)}


# ============================================================
# Innovation #1: Procession Watchdog (>50 m off-route, >10 min stopped)
# ============================================================

class WatchdogPingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    consented: bool = True
    simulate_stopped_minutes: int = Field(default=0, ge=0, le=120)


@router.post("/processions/{procession_id}/watchdog-ping")
async def procession_watchdog_ping(procession_id: str, body: WatchdogPingRequest):
    if not body.consented:
        raise HTTPException(status_code=400, detail="Explicit GPS sharing consent is required.")

    now = datetime.now(timezone.utc)
    alerts_to_send = []
    with _db() as connection:
        row = connection.execute(
            """
            SELECT pr.id, p.official_number, p.name, pr.stopped_since,
                   ROUND(ST_Distance(
                       pr.route_geom::geography,
                       ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                   )::numeric, 1) AS off_route_m,
                   CASE WHEN pr.last_point IS NOT NULL
                        THEN ROUND(ST_Distance(
                            pr.last_point::geography,
                            ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                        )::numeric, 1)
                        ELSE NULL END AS moved_m
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.id = %s AND pr.status <> 'completed'
            """,
            (body.lon, body.lat, body.lon, body.lat, procession_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Active procession not found.")

        off_route_m = float(row[4])
        moved_m = float(row[5]) if row[5] is not None else None
        off_route = off_route_m > WATCHDOG_OFF_ROUTE_M

        prev_stopped = row[3]
        if body.simulate_stopped_minutes > 0:
            stopped_since = now - timedelta(minutes=body.simulate_stopped_minutes)
        elif moved_m is not None and moved_m <= WATCHDOG_STILL_RADIUS_M:
            stopped_since = prev_stopped or now
        else:
            stopped_since = None

        stopped_min = (now - stopped_since).total_seconds() / 60.0 if stopped_since else 0.0
        stalled = stopped_min >= WATCHDOG_STOPPED_MINUTES

        connection.execute(
            """
            UPDATE processions
            SET last_point = ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                location_updated_at = now(),
                last_seen_at = now(),
                stopped_since = %s,
                off_route_flag = %s,
                last_off_route_m = %s,
                status = CASE WHEN status = 'queued' THEN 'in_progress' ELSE status END
            WHERE id = %s
            """,
            (body.lon, body.lat, stopped_since, off_route, off_route_m, procession_id),
        )
        connection.execute(
            """
            INSERT INTO procession_track_points (procession_id, lat, lon, geom, off_route_m, off_route)
            VALUES (%s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s)
            """,
            (procession_id, body.lat, body.lon, body.lon, body.lat, off_route_m, off_route),
        )

        if off_route:
            alerts_to_send.append(
                _create_alert(
                    connection,
                    "PROCESSION_OFF_ROUTE",
                    "critical",
                    f"WATCHDOG: {row[1]} OFF ROUTE ({off_route_m} m)",
                    f"{row[2]} strayed {off_route_m} m beyond approved route (limit {int(WATCHDOG_OFF_ROUTE_M)} m).",
                    "procession",
                    procession_id,
                )
            )
        if stalled:
            alerts_to_send.append(
                _create_alert(
                    connection,
                    "PROCESSION_STALLED",
                    "warning",
                    f"WATCHDOG: {row[1]} Stopped {int(stopped_min)} min",
                    f"{row[2]} has been stationary for ~{int(stopped_min)} minutes — check for jam or incident.",
                    "procession",
                    procession_id,
                )
            )
        connection.commit()

    for alert in alerts_to_send:
        await ops_events.broadcast(alert)
    await ops_events.broadcast(
        {
            "type": "PROCESSION_LOCATION",
            "procession_id": procession_id,
            "official_number": row[1],
            "lat": body.lat,
            "lon": body.lon,
            "off_route": off_route,
            "distance_from_route_m": off_route_m,
            "last_seen_at": now.isoformat(),
        }
    )

    return {
        "procession_id": procession_id,
        "official_number": row[1],
        "off_route": off_route,
        "distance_from_route_m": off_route_m,
        "stalled": stalled,
        "stopped_minutes": round(stopped_min, 1),
        "last_seen_at": now.isoformat(),
        "limits": {"off_route_m": WATCHDOG_OFF_ROUTE_M, "stopped_minutes": WATCHDOG_STOPPED_MINUTES},
    }


# ============================================================
# Innovation #2: Ambulance Access Check (61 real OSM hospitals)
# ============================================================

@router.post("/processions/{procession_id}/ambulance-check")
async def ambulance_access_check(procession_id: str):
    """Finds real OSM hospitals whose approaches are within 150 m of a procession route
    and estimates the exact blocked time window at 3 km/h procession pace."""
    with _db() as connection:
        proc = connection.execute(
            """
            SELECT pr.id, p.official_number, pr.scheduled_start,
                   ST_AsGeoJSON(pr.route_geom), pr.distance_m
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.id = %s
            """,
            (procession_id,),
        ).fetchone()
        if not proc:
            raise HTTPException(status_code=404, detail="Procession not found.")
        geom_json = proc[3]
        hospitals = connection.execute(
            """
            WITH route AS (
                SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326) AS g
            )
            SELECT f.id, f.name, ST_Y(f.geom), ST_X(f.geom),
                   ROUND(ST_Distance(f.geom::geography, route.g::geography)::numeric, 1) AS dist_m,
                   ST_LineLocatePoint(route.g, f.geom) AS frac
            FROM gis_features f CROSS JOIN route
            WHERE f.is_simulation IS FALSE
              AND f.category = 'hospital'
              AND ST_DWithin(f.geom::geography, route.g::geography, 150)
            ORDER BY dist_m ASC
            LIMIT 15
            """,
            (geom_json,),
        ).fetchall()

        total_dist_m = float(proc[4] or 1000.0)
        total_min = max(15.0, total_dist_m / 50.0)
        base_start = proc[2] or datetime.now(timezone.utc)
        warnings = []
        for h in hospitals:
            frac = float(h[5] or 0.0)
            eta_offset = round(frac * total_min)
            win_start = (base_start + timedelta(minutes=max(0, eta_offset - 5))).strftime("%H:%M")
            win_end = (base_start + timedelta(minutes=eta_offset + 15)).strftime("%H:%M")
            warnings.append(
                {
                    "hospital_id": h[0],
                    "name": h[1],
                    "lat": h[2],
                    "lon": h[3],
                    "distance_m": float(h[4]),
                    "estimated_block_window": f"{win_start}–{win_end}",
                    "advisory": "Keep emergency lane clear or assign alternate ambulance detour; officer must confirm.",
                }
            )
        connection.execute(
            "UPDATE processions SET hospital_warnings = %s WHERE id = %s",
            (Jsonb(warnings), procession_id),
        )
        connection.commit()

    return {
        "procession_id": procession_id,
        "official_number": proc[1],
        "hospitals_affected": len(warnings),
        "warnings": warnings,
        "note": "Based on OpenStreetMap hospitals in Shivamogga. Officer must confirm any ambulance detour.",
    }


# ============================================================
# Core Innovation A: Safe Passage (Idol + Trailer Height vs Hazards)
# ============================================================

class HazardCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["low_wire", "arch", "tree_branch", "bridge", "narrow_road", "other"]
    title: str = Field(min_length=2, max_length=160)
    clearance_m: float = Field(gt=0.5, le=20.0)
    source: Literal["mescom_verified", "officer_measured", "municipal_verified"] = "officer_measured"
    notes: str = Field(default="", max_length=500)
    lat: float = Field(ge=SOUTH, le=NORTH)
    lon: float = Field(ge=WEST, le=EAST)


class SafePassageCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    procession_id: str | None = None
    route_geometry: dict | None = None
    idol_height_m: float = Field(gt=0, le=25)
    trailer_height_m: float = Field(ge=0, le=10)
    safety_margin_m: float = Field(default=0.5, ge=0.0, le=3.0)


@router.get("/hazards")
def list_route_hazards():
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, kind, title, clearance_m, measured_by, source, notes, lat, lon, is_active, measured_at
            FROM route_hazards WHERE is_active IS TRUE ORDER BY clearance_m ASC
            """
        ).fetchall()
    return {
        "hazards": [
            {
                "id": r[0],
                "kind": r[1],
                "title": r[2],
                "clearance_m": float(r[3]),
                "measured_by": r[4],
                "source": r[5],
                "notes": r[6],
                "lat": r[7],
                "lon": r[8],
                "is_active": r[9],
                "measured_at": r[10].isoformat(),
            }
            for r in rows
        ]
    }


@router.post("/hazards", status_code=201)
async def create_route_hazard(body: HazardCreate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    hid = f"haz-{uuid.uuid4()}"
    with _db() as connection:
        connection.execute(
            """
            INSERT INTO route_hazards (id, kind, title, clearance_m, measured_by, source, notes, lat, lon, geom)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326))
            """,
            (hid, body.kind, body.title.strip(), body.clearance_m, user["full_name"], body.source, body.notes.strip(), body.lat, body.lon, body.lon, body.lat),
        )
        write_audit_log(connection, user, "HAZARD_TAGGED", "route_hazard", hid, {"kind": body.kind, "clearance_m": body.clearance_m})
        connection.commit()
    await ops_events.broadcast(
        {
            "type": "HAZARD_TAGGED",
            "severity": "warning",
            "title": f"Overhead Hazard Tagged: {body.clearance_m} m",
            "message": f"{body.title.strip()} ({body.kind.replace('_', ' ')}) measured by {user['full_name']}.",
            "entity_id": hid,
        }
    )
    return {"id": hid, "clearance_m": body.clearance_m, "kind": body.kind}


@router.delete("/hazards/{hazard_id}")
def remove_route_hazard(hazard_id: str, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        connection.execute("UPDATE route_hazards SET is_active = FALSE WHERE id = %s", (hazard_id,))
        write_audit_log(connection, user, "HAZARD_CLEARED", "route_hazard", hazard_id)
        connection.commit()
    return {"id": hazard_id, "is_active": False}


@router.post("/hazards/safe-passage-check")
def check_safe_passage(body: SafePassageCheckRequest):
    """Exact PostGIS Safe Passage check: flags every tagged overhead hazard within 15 m
    where clearance_m < idol_height + trailer_height + safety_margin."""
    required_m = round(body.idol_height_m + body.trailer_height_m + body.safety_margin_m, 2)
    with _db() as connection:
        geom_json = json.dumps(body.route_geometry) if body.route_geometry else None
        if not geom_json and body.procession_id:
            r = connection.execute("SELECT ST_AsGeoJSON(route_geom) FROM processions WHERE id = %s", (body.procession_id,)).fetchone()
            if r:
                geom_json = r[0]
        if not geom_json:
            raise HTTPException(status_code=422, detail="Provide a procession_id or route_geometry.")

        total_hazards_in_db = connection.execute("SELECT COUNT(*) FROM route_hazards WHERE is_active IS TRUE").fetchone()[0]
        conflicts = connection.execute(
            """
            WITH route AS (
                SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography AS g
            )
            SELECT h.id, h.kind, h.title, h.clearance_m, h.source, h.measured_by, h.lat, h.lon,
                   ROUND(ST_Distance(h.geom::geography, route.g)::numeric, 1) AS dist_m
            FROM route_hazards h CROSS JOIN route
            WHERE h.is_active IS TRUE
              AND ST_DWithin(h.geom::geography, route.g, 15)
              AND h.clearance_m < %s
            ORDER BY h.clearance_m ASC
            """,
            (geom_json, required_m),
        ).fetchall()

        status = "blocked" if conflicts else ("unknown_no_hazards_tagged" if total_hazards_in_db == 0 else "no_recorded_conflicts")
        if body.procession_id:
            connection.execute("UPDATE processions SET safe_passage_status = %s WHERE id = %s", (status, body.procession_id))
            connection.commit()

    return {
        "required_clearance_m": required_m,
        "idol_height_m": body.idol_height_m,
        "trailer_height_m": body.trailer_height_m,
        "safety_margin_m": body.safety_margin_m,
        "status": status,
        "conflicts": [
            {
                "id": c[0],
                "kind": c[1],
                "title": c[2],
                "clearance_m": float(c[3]),
                "shortfall_m": round(required_m - float(c[3]), 2),
                "source": c[4],
                "measured_by": c[5],
                "lat": c[6],
                "lon": c[7],
                "distance_from_route_m": float(c[8]),
            }
            for c in conflicts
        ],
        "disclaimer": (
            "Unmapped overhead wires or arches are invisible to the system. "
            "No hazards recorded does NOT certify the route as physically safe."
        ),
    }


# ============================================================
# Core Innovation D: Explainable Risk Score
# ============================================================

@router.get("/pandals/{pandal_id}/risk-score")
def explainable_risk_score(pandal_id: str, user: dict = Depends(require_user)):
    with _db() as connection:
        p = connection.execute(
            """
            SELECT official_number, name, expected_crowd, past_incidents_count,
                   is_disputed, has_dj, idol_height_m, trailer_height_m,
                   ST_Y(geom), ST_X(geom)
            FROM pandals WHERE id = %s
            """,
            (pandal_id,),
        ).fetchone()
        if not p:
            raise HTTPException(status_code=404, detail="Pandal not found.")

        near_rel = connection.execute(
            """
            SELECT COUNT(*) FROM gis_features
            WHERE is_simulation IS FALSE AND category IN ('mosque', 'religious_site')
              AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 150)
            """,
            (p[9], p[8]),
        ).fetchone()[0]
        near_hosp = connection.execute(
            """
            SELECT COUNT(*) FROM gis_features
            WHERE is_simulation IS FALSE AND category = 'hospital'
              AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 150)
            """,
            (p[9], p[8]),
        ).fetchone()[0]
        open_grv = connection.execute(
            "SELECT COUNT(*) FROM grievances WHERE pandal_id = %s AND status NOT IN ('resolved', 'closed')",
            (pandal_id,),
        ).fetchone()[0]
        failed_checks = connection.execute(
            "SELECT COUNT(*) FROM corrective_actions WHERE pandal_id = %s AND status IN ('open', 'submitted')",
            (pandal_id,),
        ).fetchone()[0]

    reasons = []
    score = 0

    def add(pts: int, factor: str, detail: str):
        nonlocal score
        if pts > 0:
            score += pts
            reasons.append({"points": pts, "factor": factor, "detail": detail})

    crowd = int(p[2] or 0)
    add(30 if crowd >= 10000 else (18 if crowd >= 2500 else 5), "Expected crowd", f"{crowd:,} attendees")
    total_h = float(p[6] or 3.0) + float(p[7] or 1.5)
    add(15 if total_h >= 6.0 else (8 if total_h >= 4.5 else 0), "Idol + trailer height", f"{total_h:.1f} m combined height")
    add(min(20, int(p[3] or 0) * 8), "Past incidents", f"{p[3]} historical incident(s) recorded")
    add(15 if p[4] else 0, "Land dispute", "Land marked disputed" if p[4] else "")
    add(10 if p[5] else 0, "DJ / Sound system", "Amplified sound system declared" if p[5] else "")
    add(min(15, int(near_rel) * 8), "Nearby religious sites (OSM)", f"{near_rel} mapped within 150 m")
    add(min(10, int(near_hosp) * 5), "Nearby hospitals (OSM)", f"{near_hosp} mapped within 150 m")
    add(min(15, int(open_grv) * 5), "Open grievances", f"{open_grv} unresolved complaint(s)")
    add(min(20, int(failed_checks) * 10), "Failed safety checks", f"{failed_checks} open corrective action(s)")

    band = "A" if score >= 55 else ("B" if score >= 30 else "C")
    return {
        "pandal_id": pandal_id,
        "official_number": p[0],
        "pandal_name": p[1],
        "score": min(100, score),
        "suggested_category": band,
        "reasons": reasons,
        "note": "Transparent rule-based risk score. Officer makes the final A/B/C decision.",
    }
