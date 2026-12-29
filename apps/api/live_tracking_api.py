"""Live Procession GPS Breadcrumb Trail, Geo-Tagged Checkpoint Photos,
and Admin Unified All-Mandals Console API."""

import os
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile

from approval_workflow import _count_route_red_zones
from auth import require_roles, require_user, write_audit_log
from operations import _signed_certificate, events as ops_events
from platform_api import _create_alert, _s3_client, _upload_document

router = APIRouter(prefix="/api/platform", tags=["live tracking & all mandals"])


@contextmanager
def _db():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="Database is not configured.")
    with psycopg.connect(database_url, connect_timeout=4) as connection:
        yield connection


@router.post("/processions/{procession_id}/checkpoint-photo", status_code=201)
async def upload_checkpoint_photo(
    procession_id: str,
    lat: Annotated[float, Form(ge=-90, le=90)],
    lon: Annotated[float, Form(ge=-180, le=180)],
    photo: UploadFile = File(...),
    caption: Annotated[str, Form(max_length=300)] = "",
    user: dict = Depends(require_user),
):
    """Upload a live geo-tagged camera photo during an organiser's procession.
    Computes distance from the approved route, stores photo privately in MinIO,
    updates last-seen GPS position, and broadcasts live alert to Police Command."""
    with _db() as connection:
        row = connection.execute(
            """
            SELECT pr.id, p.id, p.official_number, p.name, p.owner_user_id,
                   ROUND(ST_Distance(
                       pr.route_geom::geography,
                       ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                   )::numeric, 1) AS dist_m
            FROM processions pr JOIN pandals p ON p.id = pr.pandal_id
            WHERE pr.id = %s
            """,
            (lon, lat, procession_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Procession not found.")
        if user["role"] == "organiser" and row[4] != user["id"]:
            raise HTTPException(status_code=403, detail="You can only upload checkpoint photos for your own procession.")

    photo_key, content_type, _ = await _upload_document(photo, "checkpoints")
    cp_id = str(uuid.uuid4())
    dist_m = float(row[5] or 0.0)
    off_route = dist_m > 50.0

    with _db() as connection:
        connection.execute(
            """
            INSERT INTO procession_checkpoints (
                id, procession_id, pandal_id, uploaded_by_user_id, uploaded_by_name,
                lat, lon, geom, distance_from_route_m, caption, photo_object_key, photo_content_type
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, %s, %s)
            """,
            (
                cp_id, procession_id, row[1], user["id"], user["full_name"],
                lat, lon, lon, lat, dist_m, caption.strip(), photo_key, content_type,
            ),
        )
        # Also record breadcrumb & refresh live position
        connection.execute(
            """
            INSERT INTO procession_track_points (procession_id, lat, lon, geom, off_route_m, off_route)
            VALUES (%s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s)
            """,
            (procession_id, lat, lon, lon, lat, dist_m, off_route),
        )
        connection.execute(
            """
            UPDATE processions
            SET last_point = ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                last_seen_at = now(),
                location_updated_at = now(),
                off_route_flag = %s,
                last_off_route_m = %s,
                status = CASE WHEN status = 'queued' THEN 'in_progress' ELSE status END
            WHERE id = %s
            """,
            (lon, lat, off_route, dist_m, procession_id),
        )
        write_audit_log(
            connection,
            user,
            "CHECKPOINT_PHOTO_UPLOADED",
            "procession",
            procession_id,
            {"checkpoint_id": cp_id, "official_number": row[2], "lat": lat, "lon": lon, "distance_from_route_m": dist_m},
        )
        alert = _create_alert(
            connection,
            "CHECKPOINT_PHOTO",
            "warning" if off_route else "info",
            f"Geo-Photo Check-In: {row[2]}" + (" (OFF ROUTE)" if off_route else ""),
            f"{row[3]} uploaded a live checkpoint photo ({dist_m} m from route)"
            + (f" · {caption.strip()}" if caption.strip() else ""),
            "procession",
            procession_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {
        "id": cp_id,
        "procession_id": procession_id,
        "pandal_id": row[1],
        "official_number": row[2],
        "lat": lat,
        "lon": lon,
        "distance_from_route_m": dist_m,
        "off_route": off_route,
        "caption": caption.strip(),
        "photo_url": f"/api/platform/procession-checkpoints/{cp_id}/photo",
        "captured_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/procession-checkpoints/{checkpoint_id}/photo")
def get_checkpoint_photo(checkpoint_id: str, user: dict = Depends(require_user)):
    with _db() as connection:
        row = connection.execute(
            """
            SELECT c.photo_object_key, c.photo_content_type, p.owner_user_id
            FROM procession_checkpoints c
            JOIN pandals p ON p.id = c.pandal_id
            WHERE c.id = %s
            """,
            (checkpoint_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Checkpoint photo not found.")
        if user["role"] == "organiser" and row[2] != user["id"]:
            raise HTTPException(status_code=403, detail="Access denied.")

    bucket = os.environ.get("MINIO_BUCKET", "festival-media")
    client = _s3_client()
    try:
        obj = client.get_object(Bucket=bucket, Key=row[0])
        content = obj["Body"].read()
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Photo object not available in storage.") from exc

    return Response(content=content, media_type=row[1] or "image/jpeg")


@router.get("/mandals-overview")
def list_mandals_overview(user: dict = Depends(require_user)):
    """Unified Admin/Officer master list of ALL mandals with live tracking,
    photo counts, approval state, category, slots, and compliance counts."""
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT p.id, p.official_number, p.name, p.committee_name, p.organiser_name,
                   p.organiser_phone, p.station_code, p.category, p.expected_crowd,
                   p.land_type, p.is_disputed, p.has_dj, p.registration_type,
                   p.verification_status, p.immersion_day_wave, p.immersion_date,
                   ST_Y(p.geom), ST_X(p.geom),
                   a.id AS app_id, COALESCE(a.status, 'pending') AS app_status,
                   pr.id AS proc_id, pr.status AS proc_status, pr.approval_status AS route_status,
                   pr.last_seen_at, pr.off_route_flag, pr.last_off_route_m,
                   ST_Y(pr.last_point) AS live_lat, ST_X(pr.last_point) AS live_lon,
                   s.slot_date, s.start_time, s.end_time,
                   ip.name AS immersion_name,
                   c.id AS cert_id,
                   (SELECT COUNT(*) FROM procession_checkpoints pc WHERE pc.pandal_id = p.id) AS photo_count,
                   (SELECT COUNT(*) FROM procession_track_points pt WHERE pt.procession_id = pr.id) AS track_count,
                   (SELECT COUNT(*) FROM pandal_documents d WHERE d.pandal_id = p.id) AS doc_count,
                   (SELECT COUNT(*) FROM safety_inspections si WHERE si.pandal_id = p.id) AS insp_count,
                   (SELECT COUNT(*) FROM grievances g WHERE g.pandal_id = p.id) AS grv_count
            FROM pandals p
            LEFT JOIN applications a ON a.pandal_id = p.id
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
            ORDER BY pr.last_seen_at DESC NULLS LAST, p.created_at DESC
            """
        ).fetchall()

    now = datetime.now(timezone.utc)
    mandals = []
    for r in rows:
        last_seen = r[23]
        is_live = bool(last_seen and (now - last_seen).total_seconds() <= 180)  # active within 3 min
        mandals.append(
            {
                "id": r[0],
                "official_number": r[1],
                "name": r[2],
                "committee_name": r[3],
                "organiser_name": r[4],
                "organiser_phone": r[5],
                "station_code": r[6],
                "category": r[7],
                "expected_crowd": r[8],
                "land_type": r[9],
                "is_disputed": bool(r[10]),
                "has_dj": bool(r[11]),
                "registration_type": r[12],
                "verification_status": r[13],
                "immersion_day_wave": r[14],
                "immersion_date": r[15].isoformat() if r[15] else None,
                "lat": float(r[16]),
                "lon": float(r[17]),
                "application_id": r[18],
                "application_status": r[19],
                "procession_id": r[20],
                "procession_status": r[21],
                "route_status": r[22],
                "last_seen_at": last_seen.isoformat() if last_seen else None,
                "is_live_now": is_live,
                "off_route_flag": bool(r[24]),
                "last_off_route_m": float(r[25]) if r[25] is not None else None,
                "live_lat": float(r[26]) if r[26] is not None else None,
                "live_lon": float(r[27]) if r[27] is not None else None,
                "slot_date": r[28].isoformat() if r[28] else None,
                "start_time": r[29],
                "end_time": r[30],
                "immersion_name": r[31],
                "certificate_id": r[32],
                "photo_count": int(r[33]),
                "track_count": int(r[34]),
                "doc_count": int(r[35]),
                "inspection_count": int(r[36]),
                "grievance_count": int(r[37]),
            }
        )
    return {"total": len(mandals), "mandals": mandals}


@router.get("/mandals/{pandal_id}/full-profile")
def get_mandal_full_profile(pandal_id: str, user: dict = Depends(require_user)):
    """Return EVERYTHING about a single mandal in one call for the Admin All-Mandals drawer
    (or for the owning organiser)."""
    with _db() as connection:
        p = connection.execute(
            """
            SELECT p.id, p.official_number, p.name, p.committee_name, p.organiser_name,
                   p.organiser_phone, p.station_code, p.address, p.event_timings,
                   p.category, p.category_override_note, p.expected_crowd,
                   p.past_incidents_count, p.past_fights_notes, p.land_type, p.is_disputed,
                   p.has_dj, p.registration_type, p.verification_status, p.verified_by,
                   p.verification_notes, p.immersion_day_wave, p.immersion_date,
                   ST_Y(p.geom), ST_X(p.geom), p.owner_user_id, p.rapid_log_notes,
                   p.assisted_consent_note, p.idol_height_m, p.trailer_height_m,
                   a.id, a.status, a.officer_remarks, a.decided_by, a.decided_at
            FROM pandals p
            LEFT JOIN applications a ON a.pandal_id = p.id
            WHERE p.id = %s
            """,
            (pandal_id,),
        ).fetchone()
        if not p:
            raise HTTPException(status_code=404, detail="Mandal not found.")
        if user["role"] == "organiser" and p[25] != user["id"]:
            raise HTTPException(status_code=403, detail="Access denied.")

        proc_row = connection.execute(
            """
            SELECT pr.id, pr.start_name, pr.end_name, pr.route_geojson, pr.distance_m,
                   pr.estimated_duration_min, pr.scheduled_start, pr.status, pr.approval_status,
                   pr.last_seen_at, pr.off_route_flag, pr.last_off_route_m, pr.stopped_since,
                   ST_Y(pr.last_point), ST_X(pr.last_point), pr.review_remarks
            FROM processions pr
            WHERE pr.pandal_id = %s
            ORDER BY (pr.approval_status = 'approved') DESC, pr.created_at DESC
            LIMIT 1
            """,
            (pandal_id,),
        ).fetchone()

        track_coords = []
        track_points = []
        if proc_row:
            tp_rows = connection.execute(
                """
                SELECT lat, lon, off_route_m, off_route, recorded_at
                FROM procession_track_points
                WHERE procession_id = %s
                ORDER BY recorded_at ASC
                LIMIT 500
                """,
                (proc_row[0],),
            ).fetchall()
            for tr in tp_rows:
                track_coords.append([float(tr[1]), float(tr[0])])
                track_points.append(
                    {
                        "lat": float(tr[0]),
                        "lon": float(tr[1]),
                        "off_route_m": float(tr[2]),
                        "off_route": bool(tr[3]),
                        "recorded_at": tr[4].isoformat() if tr[4] else None,
                    }
                )

        cp_rows = connection.execute(
            """
            SELECT id, procession_id, uploaded_by_name, lat, lon,
                   distance_from_route_m, caption, captured_at
            FROM procession_checkpoints
            WHERE pandal_id = %s
            ORDER BY captured_at DESC
            """,
            (pandal_id,),
        ).fetchall()

        slot_row = connection.execute(
            """
            SELECT s.id, s.slot_date, s.start_time, s.end_time, s.status,
                   ip.name, ip.water_body, ip.lat, ip.lon
            FROM immersion_slots s
            LEFT JOIN immersion_points ip ON ip.id = s.immersion_point_id
            WHERE s.pandal_id = %s AND s.status <> 'cancelled'
            ORDER BY s.created_at DESC LIMIT 1
            """,
            (pandal_id,),
        ).fetchone()

        docs = connection.execute(
            "SELECT id, doc_type, original_filename, size_bytes, created_at FROM pandal_documents WHERE pandal_id = %s ORDER BY created_at DESC",
            (pandal_id,),
        ).fetchall()

        insps = connection.execute(
            """
            SELECT id, inspector_name, electrical_status, fire_status, structural_status,
                   crowd_status, overall_status, observations, inspected_at
            FROM safety_inspections WHERE pandal_id = %s ORDER BY inspected_at DESC
            """,
            (pandal_id,),
        ).fetchall()

        grvs = connection.execute(
            """
            SELECT id, tracking_code, category, auto_priority, status, description, created_at
            FROM grievances WHERE pandal_id = %s ORDER BY created_at DESC
            """,
            (pandal_id,),
        ).fetchall()

        cert_row = None
        if p[30]:
            cert_row = connection.execute(
                "SELECT id, payload, revoked, issued_at FROM permission_certificates WHERE application_id = %s",
                (p[30],),
            ).fetchone()

        red_zones_crossed = _count_route_red_zones(connection, proc_row[3]) if proc_row and proc_row[3] else []

    qr_data = None
    if cert_row and cert_row[1] and not cert_row[2]:
        qr_data, _ = _signed_certificate(cert_row[1])

    now = datetime.now(timezone.utc)
    last_seen = proc_row[9] if proc_row else None
    is_live = bool(last_seen and (now - last_seen).total_seconds() <= 180)

    return {
        "pandal": {
            "id": p[0],
            "official_number": p[1],
            "name": p[2],
            "committee_name": p[3],
            "organiser_name": p[4],
            "organiser_phone": p[5],
            "station_code": p[6],
            "address": p[7],
            "event_timings": p[8],
            "category": p[9],
            "category_note": p[10],
            "expected_crowd": p[11],
            "past_incidents_count": p[12],
            "past_fights_notes": p[13],
            "land_type": p[14],
            "is_disputed": bool(p[15]),
            "has_dj": bool(p[16]),
            "registration_type": p[17],
            "verification_status": p[18],
            "verified_by": p[19],
            "verification_notes": p[20],
            "immersion_day_wave": p[21],
            "immersion_date": p[22].isoformat() if p[22] else None,
            "lat": float(p[23]),
            "lon": float(p[24]),
            "rapid_log_notes": p[26],
            "assisted_consent_note": p[27],
            "idol_height_m": float(p[28] or 3.0),
            "trailer_height_m": float(p[29] or 1.5),
            "application_id": p[30],
            "application_status": p[31] or "pending",
            "officer_remarks": p[32],
            "decided_by": p[33],
            "decided_at": p[34].isoformat() if p[34] else None,
        },
        "procession": {
            "id": proc_row[0],
            "start_name": proc_row[1],
            "end_name": proc_row[2],
            "route_geometry": proc_row[3],
            "distance_m": round(proc_row[4]) if proc_row[4] else None,
            "estimated_duration_min": proc_row[5],
            "scheduled_start": proc_row[6].isoformat() if proc_row[6] else None,
            "status": proc_row[7],
            "approval_status": proc_row[8],
            "last_seen_at": last_seen.isoformat() if last_seen else None,
            "is_live_now": is_live,
            "off_route_flag": bool(proc_row[10]),
            "last_off_route_m": float(proc_row[11]) if proc_row[11] is not None else None,
            "stopped_since": proc_row[12].isoformat() if proc_row[12] else None,
            "live_lat": float(proc_row[13]) if proc_row[13] is not None else None,
            "live_lon": float(proc_row[14]) if proc_row[14] is not None else None,
            "review_remarks": proc_row[15],
        }
        if proc_row
        else None,
        "track_geojson": {"type": "LineString", "coordinates": track_coords} if len(track_coords) >= 2 else None,
        "track_points": track_points,
        "checkpoints": [
            {
                "id": c[0],
                "procession_id": c[1],
                "uploaded_by_name": c[2],
                "lat": float(c[3]),
                "lon": float(c[4]),
                "distance_from_route_m": float(c[5]),
                "caption": c[6],
                "captured_at": c[7].isoformat() if c[7] else None,
                "photo_url": f"/api/platform/procession-checkpoints/{c[0]}/photo",
            }
            for c in cp_rows
        ],
        "slot": {
            "id": slot_row[0],
            "slot_date": slot_row[1].isoformat() if slot_row[1] else None,
            "start_time": slot_row[2],
            "end_time": slot_row[3],
            "status": slot_row[4],
            "immersion_point_name": slot_row[5],
            "water_body": slot_row[6],
            "lat": float(slot_row[7]) if slot_row[7] is not None else None,
            "lon": float(slot_row[8]) if slot_row[8] is not None else None,
        }
        if slot_row
        else None,
        "red_zones_crossed": red_zones_crossed,
        "documents": [
            {
                "id": d[0],
                "doc_type": d[1],
                "original_filename": d[2],
                "size_bytes": d[3],
                "created_at": d[4].isoformat() if d[4] else None,
                "download_url": f"/api/platform/documents/{d[0]}/download",
            }
            for d in docs
        ],
        "inspections": [
            {
                "id": i[0],
                "inspector_name": i[1],
                "electrical_status": i[2],
                "fire_status": i[3],
                "structural_status": i[4],
                "crowd_status": i[5],
                "overall_status": i[6],
                "observations": i[7],
                "inspected_at": i[8].isoformat() if i[8] else None,
            }
            for i in insps
        ],
        "grievances": [
            {
                "id": g[0],
                "tracking_code": g[1],
                "category": g[2],
                "priority": g[3],
                "status": g[4],
                "description": g[5],
                "created_at": g[6].isoformat() if g[6] else None,
            }
            for g in grvs
        ],
        "certificate": {
            "id": cert_row[0],
            "revoked": bool(cert_row[2]),
            "issued_at": cert_row[3].isoformat() if cert_row[3] else None,
            "qr_data": qr_data,
        }
        if cert_row
        else None,
    }
