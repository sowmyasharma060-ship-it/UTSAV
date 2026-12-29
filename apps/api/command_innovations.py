"""Advanced Command & Field Innovations API:
- Organiser Approved Route & Slot Plans (`GET /my-approved-plans`)
- #1: 4D Procession Clash & Time-Scrubber Simulator (`GET /processions/clash-timeline`, `POST /processions/{id}/apply-stagger`)
- #2: Smart Force Deployment & Uncovered Red-Zone Gap Map (`GET /forces/coverage-gaps`)
- #3: Kannada Picture + Voice Assisted Filing (`POST /pandals/assisted-register`)
- #4: 10-Second Sudden / Unregistered Pandal Rapid Log (`POST /pandals/rapid-log`)
- #5: Offline-Verifiable Ed25519 QR Signatures (`GET /certificates/public-key`, `GET /certificates/{id}/ed25519-token`, `POST /certificates/verify-ed25519`)
"""

import base64
import hashlib
import json
import math
import os
import uuid
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from psycopg.types.json import Jsonb

from approval_workflow import RED_ZONE_CATEGORIES, _count_route_red_zones
from auth import require_roles, require_user, write_audit_log
from operations import DEPARTMENTS, _signed_certificate, events as ops_events
from platform_api import _create_alert, _nearest_station_code, _upload_document

try:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
    HAS_ED25519 = True
except ImportError:  # pragma: no cover
    HAS_ED25519 = False

router = APIRouter(prefix="/api/platform", tags=["command innovations"])

# Full Shivamogga District bounding box
DIST_SOUTH, DIST_NORTH = 13.45, 14.66
DIST_WEST, DIST_EAST = 74.62, 75.88


@contextmanager
def _db():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="Database is not configured.")
    with psycopg.connect(database_url, connect_timeout=4) as connection:
        yield connection


def _b64u_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64u_decode(text: str) -> bytes:
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)


def _ed25519_keypair():
    if not HAS_ED25519:
        raise HTTPException(status_code=503, detail="Ed25519 crypto library (cryptography) is unavailable.")
    hex_key = os.environ.get("ED25519_PRIVATE_KEY_HEX", "").strip()
    if hex_key:
        seed = bytes.fromhex(hex_key)[:32]
    else:
        secret = os.environ.get("NOC_SIGNING_SECRET", "utsav-local-dev-secret").encode("utf-8")
        seed = hashlib.sha256(b"utsav-ed25519-v1:" + secret).digest()
    priv = Ed25519PrivateKey.from_private_bytes(seed)
    return priv, priv.public_key()


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# ============================================================
# Organiser Approved Route Plan, Time Slot & Class Viewer
# ============================================================

@router.get("/my-approved-plans")
def get_my_approved_plans(user: dict = Depends(require_user)):
    """Show the organiser their admin-approved route plan, immersion slot,
    red zones crossed, A/B/C category, remarks, and QR certificate."""
    is_staff = user["role"] in ("admin", "officer")
    with _db() as connection:
        params: list = []
        where = "a.status = 'approved'"
        if not is_staff:
            where += " AND p.owner_user_id = %s"
            params.append(user["id"])

        rows = connection.execute(
            f"""
            SELECT p.id, p.official_number, p.name, p.station_code, p.category,
                   p.category_override_note, p.expected_crowd, p.has_dj,
                   ST_Y(p.geom), ST_X(p.geom),
                   a.id, a.officer_remarks, a.decided_by, a.decided_at,
                   pr.id, pr.start_name, pr.end_name, pr.route_geojson,
                   pr.distance_m, pr.estimated_duration_min, pr.scheduled_start,
                   pr.approval_status, pr.sensitive_zone_status, pr.review_remarks,
                   s.id, s.slot_date, s.start_time, s.end_time, s.status,
                   ip.name, ip.water_body, ip.lat, ip.lon,
                   c.id, c.payload, c.revoked
            FROM applications a
            JOIN pandals p ON p.id = a.pandal_id
            LEFT JOIN LATERAL (
                SELECT * FROM processions WHERE pandal_id = p.id
                ORDER BY (approval_status = 'approved') DESC, created_at DESC LIMIT 1
            ) pr ON TRUE
            LEFT JOIN LATERAL (
                SELECT * FROM immersion_slots WHERE pandal_id = p.id AND status <> 'cancelled'
                ORDER BY created_at DESC LIMIT 1
            ) s ON TRUE
            LEFT JOIN immersion_points ip ON ip.id = COALESCE(s.immersion_point_id, pr.immersion_point_id)
            LEFT JOIN permission_certificates c ON c.application_id = a.id
            WHERE {where}
            ORDER BY a.decided_at DESC NULLS LAST, p.created_at DESC
            """,
            params,
        ).fetchall()

        plans = []
        for r in rows:
            route_geom = r[17]
            red_zones_crossed = _count_route_red_zones(connection, route_geom) if route_geom else []
            qr_data = None
            if r[33] and r[34] and not r[35]:
                qr_data, _ = _signed_certificate(r[34])
            plans.append(
                {
                    "pandal_id": r[0],
                    "official_number": r[1],
                    "pandal_name": r[2],
                    "station_code": r[3],
                    "category": r[4],
                    "category_note": r[5],
                    "expected_crowd": r[6],
                    "has_dj": r[7],
                    "location": {"lat": r[8], "lon": r[9]},
                    "application_id": r[10],
                    "officer_remarks": r[11],
                    "decided_by": r[12],
                    "decided_at": r[13].isoformat() if r[13] else None,
                    "procession": {
                        "id": r[14],
                        "start_name": r[15],
                        "end_name": r[16],
                        "route_geometry": route_geom,
                        "distance_m": round(r[18]) if r[18] else None,
                        "estimated_duration_min": r[19],
                        "scheduled_start": r[20].isoformat() if r[20] else None,
                        "approval_status": r[21],
                        "sensitive_zone_status": r[22],
                        "review_remarks": r[23],
                    }
                    if r[14]
                    else None,
                    "slot": {
                        "id": r[24],
                        "slot_date": r[25].isoformat() if r[25] else None,
                        "start_time": r[26],
                        "end_time": r[27],
                        "status": r[28],
                        "immersion_point_name": r[29],
                        "water_body": r[30],
                        "lat": r[31],
                        "lon": r[32],
                    }
                    if r[24]
                    else None,
                    "red_zones_crossed": red_zones_crossed,
                    "certificate_id": r[33],
                    "certificate_revoked": bool(r[35]) if r[33] else False,
                    "qr_data": qr_data,
                }
            )
    return {"total": len(plans), "plans": plans}


# ============================================================
# #1: 4D Procession Clash & Time-Scrubber Simulator
# ============================================================

def _minutes_of_day(hhmm: str | None, fallback: int = 16 * 60) -> int:
    if not hhmm:
        return fallback
    try:
        parts = hhmm.split(":")
        return int(parts[0]) * 60 + int(parts[1])
    except Exception:
        return fallback


def _fmt_hhmm(total_min: int) -> str:
    m = max(0, min(23 * 60 + 59, int(round(total_min))))
    return f"{m // 60:02d}:{m % 60:02d}"


def _sample_positions(connection, procs: list[dict], speed_kmh: float, step_min: int) -> dict[str, dict[int, tuple[float, float]]]:
    """Use PostGIS ST_LineInterpolatePoint to project each procession's GPS every step_min."""
    m_per_min = (speed_kmh * 1000.0) / 60.0
    timeline: dict[str, dict[int, tuple[float, float]]] = {}
    for pr in procs:
        dist_m = max(50.0, float(pr["distance_m"] or 1500.0))
        dur_min = max(step_min, int(math.ceil(dist_m / m_per_min)))
        start_min = pr["start_min"]
        positions: dict[int, tuple[float, float]] = {}
        fracs = []
        t = 0
        while t <= dur_min:
            frac = min(1.0, (t * m_per_min) / dist_m)
            fracs.append((start_min + t, frac))
            t += step_min
        if fracs[-1][1] < 1.0:
            fracs.append((start_min + dur_min, 1.0))

        # Interpolate points in a single query per procession
        geom_json = json.dumps(pr["route_geometry"])
        frac_array = [f for _, f in fracs]
        rows = connection.execute(
            """
            WITH line AS (
                SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326) AS g
            )
            SELECT idx,
                   ST_Y(ST_LineInterpolatePoint(line.g, frac)) AS lat,
                   ST_X(ST_LineInterpolatePoint(line.g, frac)) AS lon
            FROM line, unnest(%s::double precision[]) WITH ORDINALITY AS u(frac, idx)
            ORDER BY idx
            """,
            (geom_json, frac_array),
        ).fetchall()
        for (minute_key, _), (_, lat, lon) in zip(fracs, rows):
            positions[minute_key] = (float(lat), float(lon))
        timeline[pr["id"]] = positions
    return timeline


def _detect_clashes(procs: list[dict], timeline: dict[str, dict[int, tuple[float, float]]], clash_dist_m: float) -> list[dict]:
    clashes = []
    seen_pairs: dict[tuple[str, str], dict] = {}
    for i in range(len(procs)):
        for j in range(i + 1, len(procs)):
            a, b = procs[i], procs[j]
            pos_a, pos_b = timeline.get(a["id"], {}), timeline.get(b["id"], {})
            shared_mins = sorted(set(pos_a.keys()) & set(pos_b.keys()))
            for m in shared_mins:
                lat1, lon1 = pos_a[m]
                lat2, lon2 = pos_b[m]
                d = _haversine_m(lat1, lon1, lat2, lon2)
                if d <= clash_dist_m:
                    pair = (a["id"], b["id"])
                    if pair not in seen_pairs or d < seen_pairs[pair]["min_distance_m"]:
                        seen_pairs[pair] = {
                            "procession_a": {"id": a["id"], "official_number": a["official_number"], "pandal_name": a["pandal_name"], "category": a["category"]},
                            "procession_b": {"id": b["id"], "official_number": b["official_number"], "pandal_name": b["pandal_name"], "category": b["category"]},
                            "time": _fmt_hhmm(m),
                            "minute_of_day": m,
                            "min_distance_m": round(d, 1),
                            "lat": round((lat1 + lat2) / 2, 6),
                            "lon": round((lon1 + lon2) / 2, 6),
                        }
    clashes.extend(seen_pairs.values())
    return sorted(clashes, key=lambda c: c["minute_of_day"])


@router.get("/processions/clash-timeline")
def procession_clash_timeline(
    slot_date: str | None = Query(default=None),
    speed_kmh: float = Query(default=3.0, ge=0.5, le=12.0),
    clash_distance_m: float = Query(default=150.0, ge=25.0, le=1000.0),
    step_min: int = Query(default=5, ge=5, le=30),
    include_pending: bool = Query(default=True),
):
    """4D Time-Space clash detector: projects every procession along its real
    route geometry every `step_min`, flags spatial-temporal clashes, 10 PM cutoffs,
    and computes recommended staggered start times."""
    with _db() as connection:
        where = "pr.route_geojson IS NOT NULL"
        params: list = []
        if not include_pending:
            where += " AND pr.approval_status = 'approved'"
        rows = connection.execute(
            f"""
            SELECT pr.id, p.id, p.official_number, p.name, p.category,
                   pr.start_name, pr.end_name, pr.route_geojson,
                   COALESCE(pr.distance_m, ST_Length(pr.route_geom::geography)) AS dist_m,
                   pr.scheduled_start, pr.approval_status, pr.has_dj,
                   s.slot_date, s.start_time, s.end_time
            FROM processions pr
            JOIN pandals p ON p.id = pr.pandal_id
            LEFT JOIN LATERAL (
                SELECT slot_date, start_time, end_time FROM immersion_slots
                WHERE pandal_id = p.id AND status <> 'cancelled'
                ORDER BY created_at DESC LIMIT 1
            ) s ON TRUE
            WHERE {where}
            ORDER BY pr.created_at ASC
            """,
            params,
        ).fetchall()

        procs = []
        for idx, r in enumerate(rows):
            row_date = r[12].isoformat() if r[12] else (r[9].date().isoformat() if r[9] else None)
            if slot_date and row_date and row_date != slot_date:
                continue
            if r[13]:
                st_min = _minutes_of_day(r[13])
            elif r[9]:
                st_min = r[9].hour * 60 + r[9].minute
            else:
                # Default fallback start time if not scheduled yet
                st_min = (16 * 60) + (idx % 4) * 15
            dist_m = float(r[8] or 1500.0)
            dur_min = max(step_min, int(math.ceil(dist_m / ((speed_kmh * 1000.0) / 60.0))))
            procs.append(
                {
                    "id": r[0],
                    "pandal_id": r[1],
                    "official_number": r[2],
                    "pandal_name": r[3],
                    "category": r[4],
                    "start_name": r[5],
                    "end_name": r[6],
                    "route_geometry": r[7],
                    "distance_m": round(dist_m),
                    "start_min": st_min,
                    "start_time": _fmt_hhmm(st_min),
                    "end_time": _fmt_hhmm(st_min + dur_min),
                    "duration_min": dur_min,
                    "approval_status": r[10],
                    "has_dj": bool(r[11]),
                    "slot_date": row_date,
                    "post_10pm_overrun": (st_min + dur_min) > 22 * 60,
                }
            )

        timeline = _sample_positions(connection, procs, speed_kmh, step_min)
        clashes = _detect_clashes(procs, timeline, clash_distance_m)

        # Compute recommended staggered start time for each clashing procession_b
        for clash in clashes:
            target_id = clash["procession_b"]["id"]
            base_proc = next((p for p in procs if p["id"] == target_id), None)
            if not base_proc:
                continue
            suggested_min = None
            for delta in range(15, 181, 15):
                shifted = dict(base_proc, start_min=base_proc["start_min"] + delta)
                test_procs = [shifted if p["id"] == target_id else p for p in procs]
                test_tl = dict(timeline)
                test_tl.update(_sample_positions(connection, [shifted], speed_kmh, step_min))
                rem = _detect_clashes(test_procs, test_tl, clash_distance_m)
                if not any(target_id in (x["procession_a"]["id"], x["procession_b"]["id"]) for x in rem):
                    suggested_min = shifted["start_min"]
                    break
            clash["recommended_stagger_start"] = _fmt_hhmm(suggested_min) if suggested_min is not None else None
            clash["stagger_target_id"] = target_id

        # Build compact frame map for the time scrubber slider
        all_mins = sorted({m for pos in timeline.values() for m in pos.keys()})
        frames = []
        for m in all_mins:
            clash_ids = set()
            for c in clashes:
                if abs(c["minute_of_day"] - m) <= step_min:
                    clash_ids.add(c["procession_a"]["id"])
                    clash_ids.add(c["procession_b"]["id"])
            markers = []
            for p in procs:
                pt = timeline.get(p["id"], {}).get(m)
                if pt:
                    markers.append(
                        {
                            "id": p["id"],
                            "official_number": p["official_number"],
                            "pandal_name": p["pandal_name"],
                            "category": p["category"],
                            "lat": round(pt[0], 6),
                            "lon": round(pt[1], 6),
                            "clashing": p["id"] in clash_ids,
                        }
                    )
            frames.append({"minute": m, "time": _fmt_hhmm(m), "markers": markers})

    return {
        "speed_kmh": speed_kmh,
        "clash_distance_m": clash_distance_m,
        "step_min": step_min,
        "procession_count": len(procs),
        "processions": procs,
        "clash_count": len(clashes),
        "clashes": clashes,
        "post_10pm_overruns": [p for p in procs if p["post_10pm_overrun"]],
        "frames": frames,
    }


class ApplyStaggerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    new_start_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    slot_date: date | None = None


@router.post("/processions/{procession_id}/apply-stagger")
async def apply_stagger_start(procession_id: str, body: ApplyStaggerRequest, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    hh, mm = [int(x) for x in body.new_start_time.split(":")]
    if hh > 23 or mm > 59:
        raise HTTPException(status_code=422, detail="Invalid HH:MM time.")
    with _db() as connection:
        row = connection.execute(
            """
            SELECT pr.id, pr.pandal_id, p.official_number, p.name,
                   COALESCE(pr.estimated_duration_min, 45), p.immersion_date
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.id = %s
            """,
            (procession_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Procession not found.")
        dt = body.slot_date or row[5] or date.today()
        new_ts = datetime(dt.year, dt.month, dt.day, hh, mm, tzinfo=timezone.utc)
        end_total = min(23 * 60 + 59, hh * 60 + mm + int(row[4]))
        new_end = _fmt_hhmm(end_total)

        connection.execute(
            "UPDATE processions SET scheduled_start = %s, review_remarks = %s WHERE id = %s",
            (new_ts, f"Staggered start time applied by {user['full_name']} ({body.new_start_time}).", procession_id),
        )
        connection.execute(
            """
            UPDATE immersion_slots
            SET start_time = %s, end_time = %s, notes = %s
            WHERE pandal_id = %s AND status <> 'cancelled'
            """,
            (body.new_start_time, new_end, f"Staggered by {user['full_name']} to avoid route clash.", row[1]),
        )
        write_audit_log(
            connection,
            user,
            "PROCESSION_STAGGERED",
            "procession",
            procession_id,
            {"official_number": row[2], "new_start_time": body.new_start_time, "new_end_time": new_end},
        )
        alert = _create_alert(
            connection,
            "PROCESSION_STAGGERED",
            "info",
            f"Staggered Start: {row[2]} → {body.new_start_time}",
            f"{row[3]} rescheduled to {body.new_start_time}–{new_end} to eliminate a route clash.",
            "procession",
            procession_id,
        )
        connection.commit()
    await ops_events.broadcast(alert)
    return {"procession_id": procession_id, "official_number": row[2], "start_time": body.new_start_time, "end_time": new_end}


# ============================================================
# #2: Smart Force Deployment & Uncovered Red-Zone Gap Map
# ============================================================

@router.get("/forces/coverage-gaps")
def force_coverage_gaps(radius_m: float = Query(default=500.0, ge=100.0, le=3000.0)):
    """Identify real OSM sensitive red zones along submitted/approved processions
    that have NO police force unit within `radius_m`, and recommend the nearest standby unit."""
    with _db() as connection:
        zones = connection.execute(
            """
            SELECT DISTINCT f.id, f.category, f.name, ST_Y(f.geom), ST_X(f.geom),
                            COALESCE((f.properties->>'red_zone_buffer_m')::int, 100) AS buf_m
            FROM gis_features f
            JOIN processions pr ON ST_DWithin(
                f.geom::geography,
                pr.route_geom::geography,
                COALESCE((f.properties->>'red_zone_buffer_m')::int, 100)
            )
            WHERE f.is_simulation IS FALSE
              AND f.source IN ('openstreetmap', 'kgis_verified')
              AND f.category = ANY(%s)
            ORDER BY f.category, f.name
            """,
            (list(RED_ZONE_CATEGORIES),),
        ).fetchall()

        forces = connection.execute(
            "SELECT id, unit_name, type, status, ST_Y(geom), ST_X(geom) FROM police_forces ORDER BY unit_name"
        ).fetchall()

    force_list = [
        {"id": f[0], "unit_name": f[1], "type": f[2], "status": f[3], "lat": float(f[4]), "lon": float(f[5])}
        for f in forces
    ]
    standby_forces = [f for f in force_list if f["status"] == "standby"]

    covered = []
    gaps = []
    for z in zones:
        z_lat, z_lon = float(z[3]), float(z[4])
        nearest_any = None
        nearest_standby = None
        for f in force_list:
            d = _haversine_m(z_lat, z_lon, f["lat"], f["lon"])
            if nearest_any is None or d < nearest_any["distance_m"]:
                nearest_any = {**f, "distance_m": round(d)}
            if f["status"] == "standby" and (nearest_standby is None or d < nearest_standby["distance_m"]):
                nearest_standby = {
                    **f,
                    "distance_m": round(d),
                    "est_eta_min": max(2, round((d * 1.35) / 500.0)),  # ~30 km/h city response factor
                }
        item = {
            "id": z[0],
            "category": z[1],
            "name": z[2],
            "lat": z_lat,
            "lon": z_lon,
            "buffer_m": int(z[5]),
            "nearest_unit": nearest_any,
            "recommended_standby": nearest_standby,
        }
        if nearest_any and nearest_any["distance_m"] <= radius_m:
            covered.append(item)
        else:
            gaps.append(item)

    return {
        "radius_m": radius_m,
        "total_forces": len(force_list),
        "standby_count": len(standby_forces),
        "covered_count": len(covered),
        "gap_count": len(gaps),
        "gaps": gaps,
        "covered": covered,
    }


# ============================================================
# #4: 10-Second Sudden / Unregistered Pandal Rapid Log
# ============================================================

@router.post("/pandals/rapid-log", status_code=201)
async def rapid_log_unregistered_pandal(
    lat: Annotated[float, Form(ge=DIST_SOUTH, le=DIST_NORTH)],
    lon: Annotated[float, Form(ge=DIST_WEST, le=DIST_EAST)],
    name: Annotated[str, Form(max_length=160)] = "Unregistered Field Spot",
    notes: Annotated[str, Form(max_length=800)] = "",
    estimated_crowd: Annotated[int, Form(ge=0, le=500000)] = 200,
    photo: UploadFile | None = File(default=None),
    user: dict = Depends(require_user),
):
    """Beat-constable 10-second rapid spot capture: GPS + optional photo ->
    auto-assigns UNREG-{STATION}-{0001}, checks overlap + nearest red zone + nearest force,
    queues for SHO regularization."""
    require_roles(user, ("admin", "officer"))

    photo_key = None
    if photo and photo.filename:
        photo_key, _, _ = await _upload_document(photo, "rapid-logs")

    pandal_id = str(uuid.uuid4())
    app_id = str(uuid.uuid4())
    today = date.today()
    imm_dt = today + timedelta(days=3)

    with _db() as connection:
        st_code = _nearest_station_code(connection, lat, lon) or "SMGT"
        next_num = connection.execute(
            """
            INSERT INTO unreg_number_counters (station_code, next_value)
            VALUES (%s, 2)
            ON CONFLICT (station_code) DO UPDATE
            SET next_value = unreg_number_counters.next_value + 1
            RETURNING next_value - 1
            """,
            (st_code,),
        ).fetchone()[0]
        official_num = f"UNREG-{st_code}-{next_num:04d}"

        cat = "B" if estimated_crowd >= 1500 else "C"
        connection.execute(
            """
            INSERT INTO pandals (
                id, official_number, station_code, name, committee_name,
                category, category_suggested, category_confirmed, expected_crowd,
                land_type, is_disputed, landowner_noc_uploaded,
                installation_date, immersion_day_wave, custom_wave_label, immersion_date,
                has_dj, registration_type, field_photo_object_key, geom,
                owner_user_id, organiser_name, verification_status, verified_by,
                verified_lat, verified_lon, verified_at, rapid_log_notes
            )
            VALUES (
                %s, %s, %s, %s, 'Field Spot (Unregistered)',
                %s, %s, FALSE, %s,
                'Unknown', FALSE, FALSE,
                %s, 'day_3', '', %s,
                FALSE, 'unregistered_field_spot', %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                %s, %s, 'flagged', %s,
                %s, %s, now(), %s
            )
            """,
            (
                pandal_id, official_num, st_code, name.strip() or f"Field Spot {official_num}",
                cat, cat, estimated_crowd,
                today, imm_dt, photo_key, lon, lat,
                user["id"], user["full_name"], user["full_name"],
                lat, lon, notes.strip(),
            ),
        )
        connection.execute(
            """
            INSERT INTO applications (id, pandal_id, status, officer_remarks)
            VALUES (%s, %s, 'pending', %s)
            """,
            (app_id, pandal_id, f"Rapid-logged by {user['full_name']} — pending SHO regularization. {notes.strip()}"),
        )
        for dept in DEPARTMENTS:
            connection.execute(
                "INSERT INTO application_clearances (application_id, department, status) VALUES (%s, %s, 'pending')",
                (app_id, dept),
            )

        overlaps = connection.execute(
            """
            SELECT official_number, name, ROUND(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography)::numeric, 1)
            FROM pandals
            WHERE id <> %s AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 100)
            ORDER BY 3 ASC LIMIT 5
            """,
            (lon, lat, pandal_id, lon, lat),
        ).fetchall()

        nearest_rz = connection.execute(
            """
            SELECT category, name, ROUND(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography)::numeric, 1)
            FROM gis_features
            WHERE is_simulation IS FALSE AND category = ANY(%s)
            ORDER BY geom::geography <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography ASC
            LIMIT 3
            """,
            (lon, lat, list(RED_ZONE_CATEGORIES), lon, lat),
        ).fetchall()

        write_audit_log(
            connection,
            user,
            "RAPID_LOG_UNREGISTERED",
            "pandal",
            pandal_id,
            {"official_number": official_num, "station_code": st_code, "lat": lat, "lon": lon},
        )
        alert = _create_alert(
            connection,
            "UNREGISTERED_PANDAL_SPOTTED",
            "warning",
            f"Sudden Spot Logged: {official_num}",
            f"{name.strip() or 'Unregistered pandal'} logged in {st_code} by {user['full_name']} — awaiting SHO regularization.",
            "pandal",
            pandal_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {
        "pandal_id": pandal_id,
        "application_id": app_id,
        "official_number": official_num,
        "station_code": st_code,
        "has_photo": bool(photo_key),
        "nearby_overlaps": [{"official_number": o[0], "name": o[1], "distance_m": float(o[2])} for o in overlaps],
        "nearest_red_zones": [{"category": z[0], "name": z[1], "distance_m": float(z[2])} for z in nearest_rz],
    }


# ============================================================
# #3: Kannada Picture + Voice Assisted Filing Support
# ============================================================

class AssistedPandalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=160)
    committee_name: str = Field(default="", max_length=160)
    organiser_name: str = Field(default="", max_length=160)
    organiser_phone: str = Field(default="", max_length=24)
    expected_crowd: int = Field(default=500, ge=0, le=500000)
    land_type: Literal["Government", "Public_Road", "Private", "Unknown"] = "Government"
    has_dj: bool = False
    idol_height_m: float = Field(default=3.0, gt=0.3, le=20.0)
    immersion_day_wave: Literal["day_1", "day_3", "day_5", "day_7", "day_11", "day_21"] = "day_11"
    lat: float = Field(ge=DIST_SOUTH, le=DIST_NORTH)
    lon: float = Field(ge=DIST_WEST, le=DIST_EAST)
    assisted_mode: bool = False
    assisted_consent_note: str = Field(default="", max_length=300)


@router.post("/pandals/assisted-register", status_code=201)
async def assisted_register_pandal(body: AssistedPandalRequest, user: dict = Depends(require_user)):
    """Submit a pandal from the Kannada Picture + Voice wizard, optionally
    in Constable/Help-Desk Assisted Mode (records actor & consent in audit log)."""
    days_map = {"day_1": 1, "day_3": 3, "day_5": 5, "day_7": 7, "day_11": 11, "day_21": 21}
    today = date.today()
    imm_dt = today + timedelta(days=days_map[body.immersion_day_wave])
    pandal_id = str(uuid.uuid4())
    app_id = str(uuid.uuid4())
    cat = "A" if body.expected_crowd >= 10000 else ("B" if body.expected_crowd >= 2500 or body.has_dj else "C")

    with _db() as connection:
        st_code = _nearest_station_code(connection, body.lat, body.lon) or user.get("station_code") or "SMGT"
        next_num = connection.execute(
            """
            INSERT INTO pandal_number_counters (station_code, next_value)
            VALUES (%s, 2)
            ON CONFLICT (station_code) DO UPDATE
            SET next_value = pandal_number_counters.next_value + 1
            RETURNING next_value - 1
            """,
            (st_code,),
        ).fetchone()[0]
        official_num = f"SMG-{st_code}-{next_num:04d}"

        assisted_uid = user["id"] if body.assisted_mode else None
        consent = body.assisted_consent_note.strip() if body.assisted_mode else ""

        connection.execute(
            """
            INSERT INTO pandals (
                id, official_number, station_code, name, committee_name,
                category, category_suggested, category_confirmed, expected_crowd,
                land_type, is_disputed, landowner_noc_uploaded,
                installation_date, immersion_day_wave, custom_wave_label, immersion_date,
                has_dj, idol_height_m, registration_type, geom,
                owner_user_id, organiser_name, organiser_phone,
                assisted_by_user_id, assisted_consent_note
            )
            VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, FALSE, %s,
                %s, FALSE, FALSE,
                %s, %s, '', %s,
                %s, %s, 'registered', ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                %s, %s, %s,
                %s, %s
            )
            """,
            (
                pandal_id, official_num, st_code, body.name.strip(), body.committee_name.strip(),
                cat, cat, body.expected_crowd,
                body.land_type,
                today, body.immersion_day_wave, imm_dt,
                body.has_dj, body.idol_height_m, body.lon, body.lat,
                user["id"], body.organiser_name.strip() or user["full_name"], body.organiser_phone.strip(),
                assisted_uid, consent,
            ),
        )
        connection.execute(
            "INSERT INTO applications (id, pandal_id, status, officer_remarks) VALUES (%s, %s, 'pending', %s)",
            (app_id, pandal_id, f"Submitted via Kannada Picture/Voice Wizard{' (Assisted Mode)' if body.assisted_mode else ''}."),
        )
        for dept in DEPARTMENTS:
            connection.execute(
                "INSERT INTO application_clearances (application_id, department, status) VALUES (%s, %s, 'pending')",
                (app_id, dept),
            )
        write_audit_log(
            connection,
            user,
            "PANDAL_ASSISTED_REGISTER" if body.assisted_mode else "PANDAL_WIZARD_REGISTER",
            "pandal",
            pandal_id,
            {"official_number": official_num, "assisted_mode": body.assisted_mode, "consent_note": consent},
        )
        alert = _create_alert(
            connection,
            "NEW_APPLICATION",
            "info",
            f"New Application: {official_num}",
            f"{body.name.strip()} filed via Kannada Wizard{' (assisted)' if body.assisted_mode else ''}.",
            "application",
            app_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {
        "pandal_id": pandal_id,
        "application_id": app_id,
        "official_number": official_num,
        "station_code": st_code,
        "suggested_category": cat,
        "assisted_mode": body.assisted_mode,
    }


# ============================================================
# #5: Offline-Verifiable Ed25519 QR Signatures & Revocation Sync
# ============================================================

@router.get("/certificates/public-key")
def get_ed25519_public_key():
    """Return the platform's Ed25519 public key (raw base64 + hex), current
    revocation list, and sync timestamp so officers can verify permits offline."""
    _, pub = _ed25519_keypair()
    raw_pub = pub.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    with _db() as connection:
        rev_rows = connection.execute(
            "SELECT id FROM permission_certificates WHERE revoked IS TRUE"
        ).fetchall()
    return {
        "algorithm": "Ed25519",
        "public_key_b64": base64.b64encode(raw_pub).decode("ascii"),
        "public_key_hex": raw_pub.hex(),
        "revoked_certificate_ids": [r[0] for r in rev_rows],
        "last_synced_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/certificates/{certificate_id}/ed25519-token")
def get_ed25519_certificate_token(certificate_id: str, user: dict = Depends(require_user)):
    """Sign (and cache) an offline-verifiable Ed25519 QR token `UTS1.<payload>.<sig>`."""
    priv, _ = _ed25519_keypair()
    with _db() as connection:
        row = connection.execute(
            """
            SELECT c.id, c.payload, c.revoked, p.owner_user_id
            FROM permission_certificates c
            JOIN applications a ON a.id = c.application_id
            JOIN pandals p ON p.id = a.pandal_id
            WHERE c.id = %s
            """,
            (certificate_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Certificate not found.")
        if user["role"] == "organiser" and row[3] != user["id"]:
            raise HTTPException(status_code=403, detail="Access denied.")

        canonical = json.dumps(row[1], sort_keys=True, separators=(",", ":")).encode("utf-8")
        sig = priv.sign(canonical)
        sig_b64u = _b64u_encode(sig)
        token = f"UTS1.{_b64u_encode(canonical)}.{sig_b64u}"
        connection.execute(
            "UPDATE permission_certificates SET ed25519_signature = %s WHERE id = %s",
            (sig_b64u, certificate_id),
        )
        connection.commit()

    return {
        "certificate_id": certificate_id,
        "algorithm": "Ed25519",
        "revoked": bool(row[2]),
        "offline_token": token,
    }


class VerifyEd25519Request(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=10, max_length=8000)


@router.post("/certificates/verify-ed25519")
def verify_ed25519_token(body: VerifyEd25519Request):
    """Verify an Ed25519 `UTS1.<payload>.<sig>` token and check revocation status."""
    _, pub = _ed25519_keypair()
    parts = body.token.strip().split(".")
    if len(parts) != 3 or parts[0] != "UTS1":
        return {"valid": False, "reason": "Malformed Ed25519 offline token (expected UTS1.<payload>.<sig>)."}
    try:
        canonical = _b64u_decode(parts[1])
        sig = _b64u_decode(parts[2])
        pub.verify(sig, canonical)
        payload = json.loads(canonical.decode("utf-8"))
    except Exception:
        return {"valid": False, "reason": "Invalid Ed25519 cryptographic signature (token tampered or wrong key)."}

    cert_id = payload.get("certificate_id")
    revoked = False
    if cert_id:
        with _db() as connection:
            r = connection.execute(
                "SELECT revoked FROM permission_certificates WHERE id = %s",
                (cert_id,),
            ).fetchone()
            if r and r[0]:
                revoked = True
    if revoked:
        return {"valid": False, "reason": "Certificate was REVOKED by police.", "payload": payload, "revoked": True}
    return {
        "valid": True,
        "algorithm": "Ed25519",
        "reason": "Authentic Ed25519-signed offline permit.",
        "payload": payload,
        "revoked": False,
    }
