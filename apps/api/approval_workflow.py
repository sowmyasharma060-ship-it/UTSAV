"""Red-Zone Sensitive Area GIS API + Post-Approval Route, Time-Slot & A/B/C Classification Workflow."""

import json
import logging
import os
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from typing import Literal

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from psycopg.types.json import Jsonb

from auth import require_roles, require_user, write_audit_log
from gis import Coordinate, RouteRequest, fetch_snapped_route
from operations import DEPARTMENTS, _signed_certificate, events as ops_events
from platform_api import _create_alert

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/platform", tags=["red-zones & approval workflow"])

RED_ZONE_CATEGORIES = ("hospital", "nursing_home", "clinic", "mosque", "religious_site", "courthouse", "school")
DEFAULT_BUFFER_BY_CAT = {
    "hospital": 150,
    "nursing_home": 120,
    "clinic": 100,
    "mosque": 120,
    "religious_site": 100,
    "courthouse": 100,
    "school": 75,
}
SLOT_WINDOWS = [
    ("16:00", "18:00"),
    ("18:00", "20:00"),
    ("14:00", "16:00"),
    ("20:00", "21:30"),
]


@contextmanager
def _db():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="Database is not configured.")
    with psycopg.connect(database_url, connect_timeout=4) as connection:
        yield connection


@router.get("/red-zones")
def list_red_zones():
    """Return all scanned real OpenStreetMap sensitive red-zone areas in Shivamogga."""
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, category, name, ST_Y(geom), ST_X(geom), properties
            FROM gis_features
            WHERE is_simulation IS FALSE
              AND source IN ('openstreetmap', 'kgis_verified')
              AND category = ANY(%s)
            ORDER BY category, name
            LIMIT 600
            """,
            (list(RED_ZONE_CATEGORIES),),
        ).fetchall()

    zones = []
    counts: dict[str, int] = {}
    for r in rows:
        props = r[5] or {}
        cat = r[1]
        buffer_m = int(props.get("red_zone_buffer_m") or DEFAULT_BUFFER_BY_CAT.get(cat, 100))
        counts[cat] = counts.get(cat, 0) + 1
        zones.append(
            {
                "id": r[0],
                "category": cat,
                "name": r[2],
                "lat": r[3],
                "lon": r[4],
                "buffer_m": buffer_m,
            }
        )
    return {"total": len(zones), "counts": counts, "zones": zones}


def _count_route_red_zones(connection, geometry: dict) -> list[dict]:
    rows = connection.execute(
        """
        WITH route AS (
            SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography AS g
        )
        SELECT f.id, f.category, f.name,
               COALESCE((f.properties->>'red_zone_buffer_m')::int, 100) AS buf_m,
               ROUND(ST_Distance(f.geom::geography, route.g)::numeric, 1) AS dist_m
        FROM gis_features f CROSS JOIN route
        WHERE f.is_simulation IS FALSE
          AND f.source IN ('openstreetmap', 'kgis_verified')
          AND f.category = ANY(%s)
          AND ST_DWithin(f.geom::geography, route.g, COALESCE((f.properties->>'red_zone_buffer_m')::int, 100))
        ORDER BY dist_m ASC
        LIMIT 30
        """,
        (json.dumps(geometry), list(RED_ZONE_CATEGORIES)),
    ).fetchall()
    return [
        {"id": r[0], "category": r[1], "name": r[2], "buffer_m": r[3], "distance_m": float(r[4])}
        for r in rows
    ]


@router.post("/applications/{application_id}/suggest-approval-package")
async def suggest_approval_package(application_id: str, user: dict = Depends(require_user)):
    """When admin reviews/approves an application, compute:
    - nearest immersion water body
    - real OSRM road-snapped possible procession route
    - all real OSM red zones crossed along that path
    - best available procession start -> immersion finish time slot (before 10 PM cutoff)
    - suggested A/B/C category considering BOTH mandal & procession route."""
    require_roles(user, ("admin", "officer"))

    with _db() as connection:
        app = connection.execute(
            """
            SELECT a.id, p.id, p.official_number, p.name, p.expected_crowd,
                   p.past_incidents_count, p.has_dj, p.is_disputed, p.immersion_date,
                   ST_Y(p.geom), ST_X(p.geom), p.category
            FROM applications a JOIN pandals p ON p.id = a.pandal_id
            WHERE a.id = %s
            """,
            (application_id,),
        ).fetchone()
        if not app:
            raise HTTPException(status_code=404, detail="Application not found.")

        imm = connection.execute(
            """
            SELECT id, name, water_body, lat, lon, capacity_per_slot
            FROM immersion_points
            ORDER BY ST_Distance(
                geom::geography,
                ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
            ) ASC
            LIMIT 1
            """,
            (app[10], app[9]),
        ).fetchone()
        if not imm:
            raise HTTPException(status_code=404, detail="No immersion points configured.")

        slot_date = app[8] or date.today()
        chosen_slot = SLOT_WINDOWS[0]
        for st_t, end_t in SLOT_WINDOWS:
            used = connection.execute(
                """
                SELECT COUNT(*) FROM immersion_slots
                WHERE immersion_point_id = %s AND slot_date = %s AND start_time = %s AND status <> 'cancelled'
                """,
                (imm[0], slot_date, st_t),
            ).fetchone()[0]
            if used < int(imm[5] or 10):
                chosen_slot = (st_t, end_t)
                break

        imm_points = connection.execute(
            "SELECT id, name, lat, lon, capacity_per_slot FROM immersion_points ORDER BY name"
        ).fetchall()

    snapped = await fetch_snapped_route(
        RouteRequest(
            start=Coordinate(lat=app[9], lon=app[10]),
            end=Coordinate(lat=imm[3], lon=imm[4]),
        )
    )
    est_min = max(15, round(snapped["distance_m"] / 50.0))

    with _db() as connection:
        red_zones_hit = _count_route_red_zones(connection, snapped["geometry"])

    # Compute transparent A/B/C suggestion from BOTH mandal and procession route
    critical_hits = [z for z in red_zones_hit if z["category"] in ("hospital", "nursing_home", "mosque")]
    if app[4] >= 10000 or app[5] >= 3 or len(critical_hits) >= 3 or app[7]:
        suggested_class = "A"
    elif app[4] >= 2500 or app[5] >= 1 or len(red_zones_hit) >= 2 or app[6]:
        suggested_class = "B"
    else:
        suggested_class = "C"

    reasons = []
    if app[4] >= 2500:
        reasons.append(f"Expected crowd {app[4]:,}")
    if app[5] > 0:
        reasons.append(f"{app[5]} past incident(s)")
    if app[6]:
        reasons.append("DJ / sound system declared")
    if app[7]:
        reasons.append("Land disputed")
    if critical_hits:
        reasons.append(f"Route crosses {len(critical_hits)} hospital/nursing-home/mosque red zone(s)")
    elif red_zones_hit:
        reasons.append(f"Route passes {len(red_zones_hit)} sensitive zone(s)")

    return {
        "application_id": application_id,
        "pandal_id": app[1],
        "official_number": app[2],
        "pandal_name": app[3],
        "current_category": app[11],
        "suggested_category": suggested_class,
        "classification_reasons": reasons or ["Low crowd and minimal sensitive-zone exposure"],
        "assigned_immersion_point": {
            "id": imm[0],
            "name": imm[1],
            "water_body": imm[2],
            "lat": imm[3],
            "lon": imm[4],
            "capacity_per_slot": imm[5],
        },
        "all_immersion_points": [
            {"id": p[0], "name": p[1], "lat": p[2], "lon": p[3], "capacity": p[4]} for p in imm_points
        ],
        "possible_route": {
            "geometry": snapped["geometry"],
            "distance_m": snapped["distance_m"],
            "estimated_duration_min": est_min,
            "step_names": snapped.get("step_names", []),
        },
        "red_zones_crossed": red_zones_hit,
        "recommended_slot": {
            "slot_date": slot_date.isoformat(),
            "start_time": chosen_slot[0],
            "end_time": chosen_slot[1],
        },
    }


class FinalizeDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["approved", "on_hold", "rejected", "modification_requested"]
    remarks: str = Field(default="", max_length=1000)
    category: Literal["A", "B", "C"] | None = None
    category_note: str = Field(default="", max_length=500)
    immersion_point_id: str | None = None
    slot_date: date | None = None
    start_time: str | None = Field(default=None, max_length=10)
    end_time: str | None = Field(default=None, max_length=10)
    route_geometry: dict | None = None
    route_distance_m: float | None = None


@router.post("/applications/{application_id}/finalize-decision")
async def finalize_application_decision(
    application_id: str,
    body: FinalizeDecisionRequest,
    user: dict = Depends(require_user),
):
    require_roles(user, ("admin", "officer"))

    with _db() as connection:
        row = connection.execute(
            """
            SELECT a.id, p.id, p.official_number, p.name, p.category,
                   p.is_disputed, p.land_type, p.landowner_noc_uploaded,
                   p.has_dj, p.immersion_date, ST_Y(p.geom), ST_X(p.geom)
            FROM applications a JOIN pandals p ON p.id = a.pandal_id
            WHERE a.id = %s
            FOR UPDATE OF a
            """,
            (application_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Application not found.")
        if body.decision == "approved" and row[5]:
            raise HTTPException(status_code=409, detail="Cannot approve while land status is disputed. Place On Hold or Reject.")
        if body.decision == "approved" and row[6] == "Private" and not row[7]:
            raise HTTPException(status_code=409, detail="Private-land application needs landowner NOC before approval. Place On Hold instead.")

        final_cat = body.category or row[4]
        connection.execute(
            """
            UPDATE applications
            SET status = %s, officer_remarks = %s, decided_by = %s, decided_at = now(), updated_at = now()
            WHERE id = %s
            """,
            (body.decision, body.remarks.strip(), user["full_name"], application_id),
        )

        if body.category:
            connection.execute(
                """
                UPDATE pandals
                SET category = %s, category_confirmed = TRUE, category_override_note = %s
                WHERE id = %s
                """,
                (final_cat, body.category_note.strip(), row[1]),
            )

        cert_id = None
        qr_data = None
        assigned_procession_id = None
        assigned_slot_id = None

        if body.decision == "approved":
            for dept in DEPARTMENTS:
                connection.execute(
                    """
                    UPDATE application_clearances SET status = 'approved', updated_at = now()
                    WHERE application_id = %s AND department = %s AND status = 'pending'
                    """,
                    (application_id, dept),
                )

            # Save assigned possible route if provided
            if body.route_geometry and body.immersion_point_id:
                imm_row = connection.execute(
                    "SELECT name FROM immersion_points WHERE id = %s",
                    (body.immersion_point_id,),
                ).fetchone()
                imm_name = imm_row[0] if imm_row else "Immersion Point"
                assigned_procession_id = str(uuid.uuid4())
                est_min = max(15, round((body.route_distance_m or 1500) / 50.0))
                slot_dt = body.slot_date or row[9]
                start_ts = None
                if slot_dt and body.start_time:
                    try:
                        hh, mm = [int(x) for x in body.start_time.split(":")[:2]]
                        start_ts = datetime(slot_dt.year, slot_dt.month, slot_dt.day, hh, mm, tzinfo=timezone.utc)
                    except Exception:
                        start_ts = None
                rz_hit = _count_route_red_zones(connection, body.route_geometry)
                connection.execute(
                    """
                    INSERT INTO processions (
                        id, pandal_id, route_geom, route_geojson, has_dj, status,
                        start_name, end_name, scheduled_start, estimated_duration_min,
                        approval_status, reviewed_by, review_remarks, immersion_point_id,
                        distance_m, sensitive_zone_status
                    )
                    VALUES (
                        %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), %s, %s, 'queued',
                        %s, %s, %s, %s,
                        'approved', %s, %s, %s, %s, %s
                    )
                    """,
                    (
                        assigned_procession_id,
                        row[1],
                        json.dumps(body.route_geometry),
                        Jsonb(body.route_geometry),
                        row[8],
                        row[3],
                        imm_name,
                        start_ts,
                        est_min,
                        user["full_name"],
                        "Assigned during application approval.",
                        body.immersion_point_id,
                        body.route_distance_m,
                        "alert" if rz_hit else "clear",
                    ),
                )

            # Book assigned immersion time slot if provided
            if body.immersion_point_id and body.slot_date and body.start_time and body.end_time:
                assigned_slot_id = str(uuid.uuid4())
                connection.execute(
                    """
                    INSERT INTO immersion_slots (
                        id, immersion_point_id, pandal_id, slot_date, start_time, end_time, status, notes
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, 'scheduled', %s)
                    """,
                    (
                        assigned_slot_id,
                        body.immersion_point_id,
                        row[1],
                        body.slot_date,
                        body.start_time,
                        body.end_time,
                        f"Auto-assigned on approval by {user['full_name']} (Class {final_cat}).",
                    ),
                )

            # Issue signed QR certificate
            existing = connection.execute(
                "SELECT id, payload FROM permission_certificates WHERE application_id = %s",
                (application_id,),
            ).fetchone()
            if existing:
                cert_id = existing[0]
                qr_data, _ = _signed_certificate(existing[1])
            else:
                cert_id = str(uuid.uuid4())
                payload = {
                    "certificate_id": cert_id,
                    "title": "Consolidated Festival NOC & Permission QR",
                    "application_id": application_id,
                    "pandal_id": row[1],
                    "official_number": row[2],
                    "pandal_name": row[3],
                    "sensitivity_category": final_cat,
                    "time_slot": f"{body.slot_date} {body.start_time}-{body.end_time}" if body.slot_date and body.start_time else "",
                    "issued_at": datetime.now(timezone.utc).isoformat(),
                }
                qr_data, sig = _signed_certificate(payload)
                connection.execute(
                    """
                    INSERT INTO permission_certificates (id, application_id, title, payload, signature)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (cert_id, application_id, payload["title"], Jsonb(payload), sig),
                )

        write_audit_log(
            connection,
            user,
            f"APPLICATION_{body.decision.upper()}",
            "application",
            application_id,
            {
                "official_number": row[2],
                "category": final_cat,
                "slot": f"{body.slot_date} {body.start_time}-{body.end_time}" if body.slot_date else "",
                "procession_id": assigned_procession_id,
            },
        )
        sev = "info" if body.decision == "approved" else "warning"
        alert = _create_alert(
            connection,
            "APPLICATION_DECISION",
            sev,
            f"{row[2]} {body.decision.replace('_', ' ').title()}",
            f"{row[3]} marked {body.decision.replace('_', ' ')} (Class {final_cat})"
            + (f" · Slot {body.start_time}–{body.end_time}" if body.decision == "approved" and body.start_time else ""),
            "application",
            application_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {
        "application_id": application_id,
        "status": body.decision,
        "assigned_category": final_cat,
        "assigned_procession_id": assigned_procession_id,
        "assigned_slot_id": assigned_slot_id,
        "certificate_id": cert_id,
        "qr_data": qr_data,
    }


class FinalCategoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: Literal["A", "B", "C"]
    note: str = Field(default="", max_length=500)


@router.patch("/pandals/{pandal_id}/classify-final")
async def update_final_category(pandal_id: str, body: FinalCategoryUpdate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            """
            UPDATE pandals
            SET category = %s, category_confirmed = TRUE, category_override_note = %s
            WHERE id = %s
            RETURNING official_number, name
            """,
            (body.category, body.note.strip(), pandal_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        write_audit_log(
            connection,
            user,
            "MANDAL_CLASSIFIED",
            "pandal",
            pandal_id,
            {"official_number": row[0], "category": body.category, "note": body.note.strip()},
        )
        connection.commit()
    await ops_events.broadcast(
        {
            "type": "MANDAL_CLASSIFIED",
            "severity": "info",
            "title": f"{row[0]} Classified as Category {body.category}",
            "message": f"{row[1]} assigned Class {body.category} by {user['full_name']}.",
            "entity_id": pandal_id,
        }
    )
    return {"pandal_id": pandal_id, "official_number": row[0], "category": body.category}


@router.get("/public-records")
def list_public_reference_records():
    """Return attributed Shivamogga public-record corridors, checkpoints, advisories,
    ward immersion tanker notes, and historical police deployment benchmarks."""
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, record_type, festival_year, title, summary,
                   source_name, source_date, verification_note, details, geometry_geojson
            FROM public_reference_records
            ORDER BY record_type, festival_year DESC, id
            """
        ).fetchall()

    records = [
        {
            "id": r[0],
            "record_type": r[1],
            "festival_year": r[2],
            "title": r[3],
            "summary": r[4],
            "source_name": r[5],
            "source_date": r[6],
            "verification_note": r[7],
            "details": r[8] or {},
            "geometry": r[9],
        }
        for r in rows
    ]
    return {"total": len(records), "records": records}
