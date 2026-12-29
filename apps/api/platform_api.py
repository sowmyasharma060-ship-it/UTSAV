"""Integrated PS-03 Festival Management Platform API (all 7 modules)."""

import base64
import csv
import hmac
import io
import json
import logging
import math
import os
import re
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timezone
from typing import Annotated, Literal

import boto3
import psycopg
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from psycopg.types.json import Jsonb

from auth import hash_password, require_roles, require_user, get_optional_user, write_audit_log
from demo_seed import seed_demo_data
from geo_safety import check_sensitive_zones
from gis import Coordinate, RouteRequest, fetch_snapped_route
from route_engine import analyze_route_full
from operations import (
    DEPARTMENTS,
    DEPARTMENT_LABELS,
    _allocate_official_number,
    _certificate_secret,
    _signed_certificate,
    _suggestion_for_point,
    events as ops_events,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/platform", tags=["platform"])

MAX_DOC_BYTES = 10 * 1024 * 1024
ALLOWED_DOC_TYPES = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}


@contextmanager
def _db():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="Database is not configured.")
    try:
        with psycopg.connect(database_url, connect_timeout=4) as connection:
            yield connection
    except psycopg.Error as error:
        logger.error("Platform DB error", exc_info=True)
        raise HTTPException(status_code=503, detail="Database service is unavailable.") from error


def _s3_client():
    required = ("MINIO_ENDPOINT", "MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD")
    if any(not os.environ.get(name) for name in required):
        raise HTTPException(status_code=503, detail="Document storage is not configured.")
    return boto3.client(
        "s3",
        endpoint_url=os.environ["MINIO_ENDPOINT"],
        aws_access_key_id=os.environ["MINIO_ROOT_USER"],
        aws_secret_access_key=os.environ["MINIO_ROOT_PASSWORD"],
        region_name="us-east-1",
        config=Config(connect_timeout=3, read_timeout=10, retries={"max_attempts": 1}),
    )


def _valid_magic_bytes(content_type: str, content: bytes) -> bool:
    if content_type == "application/pdf":
        return content.startswith(b"%PDF-")
    if content_type == "image/jpeg":
        return content.startswith(b"\xff\xd8\xff")
    if content_type == "image/png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if content_type == "image/webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    return False


async def _upload_document(file: UploadFile, prefix: str) -> tuple[str, str, int]:
    content_type = file.content_type or ""
    if content_type not in ALLOWED_DOC_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Allowed file types: PDF, JPEG, PNG, or WebP.",
        )
    content = await file.read(MAX_DOC_BYTES + 1)
    if not content or len(content) > MAX_DOC_BYTES:
        raise HTTPException(status_code=413, detail="File must be between 1 byte and 10 MiB.")
    if not _valid_magic_bytes(content_type, content):
        raise HTTPException(
            status_code=415,
            detail="File content does not match the declared PDF/image type.",
        )

    ext = ALLOWED_DOC_TYPES[content_type]
    key = f"{prefix}/{uuid.uuid4()}{ext}"
    bucket = os.environ.get("MINIO_BUCKET", "festival-media")
    client = _s3_client()
    try:
        try:
            client.head_bucket(Bucket=bucket)
        except ClientError as error:
            code = str(error.response.get("Error", {}).get("Code", ""))
            if code not in {"404", "NoSuchBucket", "NotFound"}:
                raise
            client.create_bucket(Bucket=bucket)
        client.put_object(Bucket=bucket, Key=key, Body=content, ContentType=content_type)
    except (BotoCoreError, ClientError) as error:
        logger.error("MinIO upload failed", exc_info=True)
        raise HTTPException(status_code=503, detail="Document storage is unavailable.") from error
    return key, content_type, len(content)


def _safe_filename(name: str | None) -> str:
    base = os.path.basename(name or "document")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return (cleaned or "document")[:120]


def _csv_cell(value) -> str:
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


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


def _classify_grievance(description: str, requested_category: str | None) -> tuple[str, str, str]:
    lower = description.lower()
    keyword_rules = [
        ("safety", [
            "wire", "shock", "fire", "collapse", "stampede", "fight", "unsafe", "emergency",
            "accident", "spark", "hazard", "short circuit",
            "ತಂತಿ", "ಶಾಕ್", "ಬೆಂಕಿ", "ಅಪಾಯ", "ಜಗಳ", "ಅಪಘಾತ", "ವಿದ್ಯುತ್", "ತುರ್ತು", "ಕುಸಿತ",
        ], "critical"),
        ("noise", [
            "dj", "loud", "speaker", "sound", "music", "noise", "decibel", "10 pm", "late night", "horn",
            "ಡಿಜೆ", "ಶಬ್ದ", "ಧ್ವನಿ", "ಜೋರು", "ಸ್ಪೀಕರ್", "ಮೈಕ್", "ರಾತ್ರಿ",
        ], "high"),
        ("traffic", [
            "block", "traffic", "jam", "park", "road", "ambulance", "arch", "obstruction", "diversion", "congestion",
            "ಸಂಚಾರ", "ಟ್ರಾಫಿಕ್", "ರಸ್ತೆ", "ತಡೆ", "ವಾಹನ", "ಆಂಬುಲೆನ್ಸ್", "ಜಾಮ್",
        ], "medium"),
        ("sanitation", [
            "waste", "garbage", "trash", "clean", "litter", "smell", "plastic", "flower", "drain",
            "ಕಸ", "ತ್ಯಾಜ್ಯ", "ಸ್ವಚ್ಛ", "ದುರ್ವಾಸನೆ", "ಪ್ಲಾಸ್ಟಿಕ್", "ಚರಂಡಿ",
        ], "low"),
        ("nuisance", [
            "drunk", "harass", "nuisance", "trespass", "disturb", "crowd", "misbehav",
            "ಕಿರುಕುಳ", "ತೊಂದರೆ", "ಕುಡಿದು", "ಗಲಾಟೆ", "ಜನಸಂದಣಿ",
        ], "high"),
    ]
    detected_cat = None
    priority = "medium"
    matched_term = ""
    for cat, terms, prio in keyword_rules:
        for term in terms:
            if term in lower or term in description:
                detected_cat = cat
                priority = prio
                matched_term = term
                break
        if detected_cat:
            break

    final_cat = requested_category if requested_category in {"noise", "traffic", "nuisance", "safety", "sanitation", "other"} else (detected_cat or "other")
    if detected_cat == "safety" and priority == "critical":
        note = f"Auto-classified priority: CRITICAL (matched '{matched_term}'). Requires officer review."
    elif detected_cat:
        note = f"Auto-suggested category '{detected_cat}' / priority '{priority}' (matched '{matched_term}'). Officer review required."
    else:
        note = "No high-risk keyword detected; assigned default priority for station triage."
    return final_cat, priority, note


def _nearest_station_code(connection, lat: float | None, lon: float | None) -> str | None:
    if lat is not None and lon is not None:
        row = connection.execute(
            """
            SELECT code FROM police_stations
            WHERE active IS TRUE
            ORDER BY POWER(lat - %s, 2) + POWER(lon - %s, 2)
            LIMIT 1
            """,
            (lat, lon),
        ).fetchone()
        if row:
            return row[0]
    row = connection.execute("SELECT code FROM police_stations WHERE active IS TRUE ORDER BY code LIMIT 1").fetchone()
    return row[0] if row else None


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


def _overlap_radius_m(connection) -> float:
    row = connection.execute("SELECT value FROM platform_settings WHERE key = 'overlap_radius_m'").fetchone()
    if row and isinstance(row[0], dict):
        try:
            return float(row[0].get("value", 100))
        except (ValueError, TypeError):
            pass
    return 100.0


# ============================================================
# Public reference endpoints (stations & immersion points)
# ============================================================

@router.get("/stations")
def list_stations():
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT code, name, division, contact_number, lat, lon, active
            FROM police_stations ORDER BY code
            """
        ).fetchall()
    return {
        "stations": [
            {
                "code": r[0],
                "name": r[1],
                "division": r[2],
                "contact_number": r[3],
                "lat": r[4],
                "lon": r[5],
                "active": r[6],
            }
            for r in rows
        ]
    }


@router.get("/immersion-points")
def list_immersion_points():
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, name, water_body, station_code, lat, lon, capacity_per_slot,
                   facilities, status, data_source, verification_status, verified_by
            FROM immersion_points ORDER BY name
            """
        ).fetchall()
    return {
        "immersion_points": [
            {
                "id": r[0],
                "name": r[1],
                "water_body": r[2],
                "station_code": r[3],
                "lat": r[4],
                "lon": r[5],
                "capacity_per_slot": r[6],
                "facilities": r[7] or [],
                "status": r[8],
                "data_source": r[9] or "osm_water",
                "verification_status": r[10] or "unverified",
                "verified_by": r[11] or "",
            }
            for r in rows
        ]
    }


# ============================================================
# Module 1 & 2: Pandals, Documents, Overlaps, Permissions, QR Verify
# ============================================================

class PlatformPandalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=160)
    committee_name: str = Field(default="", max_length=160)
    organiser_name: str = Field(default="", max_length=120)
    organiser_phone: str = Field(default="", max_length=32)
    station_code: str = Field(pattern=r"^[A-Z0-9]{2,8}$")
    address: str = Field(default="", max_length=240)
    event_timings: str = Field(default="06:30 AM – 10:00 PM", max_length=120)
    location: Coordinate
    expected_crowd: int = Field(ge=0, le=500000)
    past_incidents_count: int = Field(default=0, ge=0, le=10000)
    past_fights_notes: str = Field(default="", max_length=2000)
    historical_troops_needed: int = Field(default=0, ge=0, le=10000)
    land_type: Literal["Government", "Public_Road", "Private"] = "Government"
    is_disputed: bool = False
    landowner_noc_uploaded: bool = False
    installation_date: date
    immersion_day_wave: Literal[
        "day_1", "day_3", "day_5", "day_7", "day_11", "day_21", "day_40_50_custom"
    ] = "day_11"
    custom_wave_label: str = Field(default="", max_length=80)
    immersion_date: date
    has_dj: bool = False
    category: Literal["A", "B", "C"] | None = None
    category_override_note: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def validate_dates(self):
        if self.immersion_date < self.installation_date:
            raise ValueError("Immersion date cannot precede installation date.")
        if self.immersion_day_wave == "day_40_50_custom" and not self.custom_wave_label.strip():
            raise ValueError("Provide a label for the custom immersion wave.")
        return self


@router.get("/pandals")
def list_platform_pandals(
    status: str | None = Query(default=None),
    station_code: str | None = Query(default=None),
    category: str | None = Query(default=None),
    user: dict | None = Depends(get_optional_user),
):
    clauses = ["p.is_simulation IS FALSE"]
    params: list = []

    if not user:
        clauses.append("a.status = 'approved'")
    elif user["role"] == "organiser":
        clauses.append("(p.owner_user_id = %s OR a.status = 'approved')")
        params.append(user["id"])

    if status:
        clauses.append("a.status = %s")
        params.append(status)
    if station_code:
        clauses.append("p.station_code = %s")
        params.append(station_code)
    if category:
        clauses.append("p.category = %s")
        params.append(category)

    where_sql = " AND ".join(clauses)
    with _db() as connection:
        rows = connection.execute(
            f"""
            SELECT p.id, p.official_number, p.station_code, p.name, p.committee_name,
                   p.organiser_name, p.organiser_phone, p.address, p.event_timings,
                   p.category, p.category_suggested, p.expected_crowd,
                   p.land_type, p.is_disputed, p.landowner_noc_uploaded,
                   p.installation_date, p.immersion_date, p.immersion_day_wave, p.custom_wave_label,
                   p.has_dj, p.registration_type,
                   p.verification_status, p.verified_by, p.verified_lat, p.verified_lon,
                   p.verified_at, p.verification_notes,
                   ST_Y(p.geom), ST_X(p.geom),
                   a.id, a.status, a.officer_remarks, a.decided_by, a.decided_at,
                   p.owner_user_id,
                (SELECT COUNT(*) FROM pandal_documents d WHERE d.pandal_id = p.id),
                   (SELECT id FROM permission_certificates c WHERE c.application_id = a.id AND c.revoked IS FALSE LIMIT 1),
                   p.verification_photo_key IS NOT NULL
            FROM pandals p
            LEFT JOIN applications a ON a.pandal_id = p.id
            WHERE {where_sql}
            ORDER BY p.created_at DESC
            """,
            params,
        ).fetchall()

    is_staff = bool(user and user["role"] in ("admin", "officer"))
    pandals = []
    for r in rows:
        is_owner = bool(user and r[34] == user["id"])
        drift_m = (
            _haversine_m(r[27], r[28], r[23], r[24])
            if r[23] is not None and r[24] is not None
            else None
        )
        pandals.append(
            {
                "id": r[0],
                "official_number": r[1],
                "station_code": r[2],
                "name": r[3],
                "committee_name": r[4],
                "organiser_name": r[5] if (is_staff or is_owner) else "",
                "organiser_phone": r[6] if (is_staff or is_owner) else "",
                "address": r[7],
                "event_timings": r[8],
                "category": r[9],
                "category_suggested": r[10],
                "expected_crowd": r[11],
                "land_type": r[12],
                "is_disputed": r[13],
                "landowner_noc_uploaded": r[14],
                "installation_date": r[15].isoformat() if r[15] else None,
                "immersion_date": r[16].isoformat() if r[16] else None,
                "immersion_day_wave": r[17],
                "custom_wave_label": r[18],
                "has_dj": r[19],
                "registration_type": r[20],
                "verification_status": r[21],
                "verified_by": r[22],
                "verified_lat": r[23],
                "verified_lon": r[24],
                "verified_at": r[25].isoformat() if r[25] else None,
                "verification_notes": r[26],
                "gps_drift_m": drift_m,
                "location": {"lat": r[27], "lon": r[28]},
                "application_id": r[29],
                "application_status": r[30] or "pending",
                "officer_remarks": r[31] or "",
                "decided_by": r[32] or "",
                "decided_at": r[33].isoformat() if r[33] else None,
                "document_count": r[35],
                "certificate_id": r[36],
                "has_verification_photo": bool(r[37]),
            }
        )
    return {"pandals": pandals}


@router.get("/pandals/overlaps")
def detect_pandal_overlaps(radius_m: float = Query(default=100.0, ge=10.0, le=1000.0)):
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT a.id, a.official_number, a.name,
                   b.id, b.official_number, b.name,
                   ROUND(ST_Distance(a.geom::geography, b.geom::geography)::numeric, 1) AS dist_m
            FROM pandals a
            JOIN pandals b ON a.id < b.id
            WHERE a.is_simulation IS FALSE
              AND b.is_simulation IS FALSE
              AND ST_DWithin(a.geom::geography, b.geom::geography, %s)
            ORDER BY dist_m ASC
            LIMIT 100
            """,
            (radius_m,),
        ).fetchall()
    return {
        "radius_m": radius_m,
        "overlaps": [
            {
                "pandal_a": {"id": r[0], "official_number": r[1], "name": r[2]},
                "pandal_b": {"id": r[3], "official_number": r[4], "name": r[5]},
                "distance_m": float(r[6]),
                "advisory": "Potential duplicate/overlapping pandal perimeter — officer review required.",
            }
            for r in rows
        ],
    }


@router.post("/pandals", status_code=201)
async def create_platform_pandal(
    request: PlatformPandalCreate,
    user: dict = Depends(require_user),
):
    pandal_id = str(uuid.uuid4())
    application_id = str(uuid.uuid4())
    broadcast_alert = None

    with _db() as connection:
        stn = connection.execute("SELECT 1 FROM police_stations WHERE code = %s", (request.station_code,)).fetchone()
        if not stn:
            raise HTTPException(status_code=422, detail="Unknown police station code.")

        suggestion = _suggestion_for_point(
            connection,
            request.location,
            request.expected_crowd,
            request.past_incidents_count,
        )
        final_category = request.category or suggestion["category"]
        if final_category != suggestion["category"] and user["role"] == "organiser":
            final_category = suggestion["category"]

        official_number = _allocate_official_number(connection, request.station_code)
        overlap_r = _overlap_radius_m(connection)
        nearby_pandals = connection.execute(
            """
            SELECT id, official_number, name,
                   ROUND(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography)::numeric, 1)
            FROM pandals
            WHERE is_simulation IS FALSE
              AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s)
            ORDER BY 4 ASC
            LIMIT 5
            """,
            (request.location.lon, request.location.lat, request.location.lon, request.location.lat, overlap_r),
        ).fetchall()

        connection.execute(
            """
            INSERT INTO pandals (
                id, official_number, station_code, name, committee_name,
                organiser_name, organiser_phone, address, event_timings,
                category, category_suggested, category_confirmed, category_override_note,
                expected_crowd, past_incidents_count, past_fights_notes, historical_troops_needed,
                land_type, is_disputed, landowner_noc_uploaded,
                installation_date, immersion_day_wave, custom_wave_label, immersion_date,
                has_dj, registration_type, geom, is_simulation, owner_user_id, verification_status
            )
            VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s,
                %s, %s, %s, %s,
                %s, 'registered', ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE, %s, 'unverified'
            )
            """,
            (
                pandal_id,
                official_number,
                request.station_code,
                request.name.strip(),
                request.committee_name.strip() or user["committee_name"],
                request.organiser_name.strip() or user["full_name"],
                request.organiser_phone.strip() or user["phone"],
                request.address.strip(),
                request.event_timings.strip(),
                final_category,
                suggestion["category"],
                user["role"] in ("admin", "officer"),
                request.category_override_note.strip(),
                request.expected_crowd,
                request.past_incidents_count,
                request.past_fights_notes.strip(),
                request.historical_troops_needed,
                request.land_type,
                request.is_disputed,
                request.landowner_noc_uploaded,
                request.installation_date,
                request.immersion_day_wave,
                request.custom_wave_label.strip(),
                request.immersion_date,
                request.has_dj,
                request.location.lon,
                request.location.lat,
                user["id"],
            ),
        )
        connection.execute(
            "INSERT INTO applications (id, pandal_id, status) VALUES (%s, %s, 'pending')",
            (application_id, pandal_id),
        )
        for dept in DEPARTMENTS:
            connection.execute(
                "INSERT INTO application_clearances (application_id, department, status) VALUES (%s, %s, 'pending')",
                (application_id, dept),
            )
        write_audit_log(
            connection,
            user,
            "PANDAL_REGISTERED",
            "pandal",
            pandal_id,
            {"official_number": official_number, "station_code": request.station_code, "overlaps": len(nearby_pandals)},
        )
        if nearby_pandals:
            broadcast_alert = _create_alert(
                connection,
                "OVERLAP_DETECTED",
                "warning",
                "Potential Pandal Overlap Detected",
                f"{official_number} ({request.name.strip()}) is within {nearby_pandals[0][3]} m of {nearby_pandals[0][1]}.",
                "pandal",
                pandal_id,
            )
        else:
            broadcast_alert = _create_alert(
                connection,
                "NEW_APPLICATION",
                "info",
                "New Pandal Application Submitted",
                f"{official_number} ({request.name.strip()}) submitted for {request.station_code}.",
                "application",
                application_id,
            )
        connection.commit()

    if broadcast_alert:
        await ops_events.broadcast(broadcast_alert)

    return {
        "pandal_id": pandal_id,
        "official_number": official_number,
        "application_id": application_id,
        "suggested_category": suggestion["category"],
        "category_reasons": suggestion["reasons"],
        "nearest_sensitive_site_m": suggestion["nearest_sensitive_site_m"],
        "overlaps": [
            {"id": n[0], "official_number": n[1], "name": n[2], "distance_m": float(n[3])}
            for n in nearby_pandals
        ],
    }


@router.post("/pandals/{pandal_id}/documents", status_code=201)
async def upload_pandal_document(
    pandal_id: str,
    doc_type: Annotated[Literal["identity_proof", "committee_details", "landowner_noc", "site_photo", "supporting"], Form()],
    file: Annotated[UploadFile, File()],
    user: dict = Depends(require_user),
):
    with _db() as connection:
        pandal = connection.execute("SELECT id, owner_user_id FROM pandals WHERE id = %s", (pandal_id,)).fetchone()
        if not pandal:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        if user["role"] == "organiser" and pandal[1] != user["id"]:
            raise HTTPException(status_code=403, detail="You can upload documents only for your own pandal.")

    key, ctype, size_bytes = await _upload_document(file, f"documents/{pandal_id}")
    doc_id = str(uuid.uuid4())
    safe_name = _safe_filename(file.filename)
    with _db() as connection:
        connection.execute(
            """
            INSERT INTO pandal_documents
                (id, pandal_id, doc_type, original_filename, content_type, size_bytes, object_key, uploaded_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (doc_id, pandal_id, doc_type, safe_name, ctype, size_bytes, key, user["id"]),
        )
        if doc_type == "landowner_noc":
            connection.execute("UPDATE pandals SET landowner_noc_uploaded = TRUE WHERE id = %s", (pandal_id,))
        write_audit_log(
            connection,
            user,
            "DOCUMENT_UPLOADED",
            "pandal",
            pandal_id,
            {"doc_id": doc_id, "doc_type": doc_type, "filename": safe_name},
        )
        connection.commit()

    return {
        "id": doc_id,
        "pandal_id": pandal_id,
        "doc_type": doc_type,
        "original_filename": safe_name,
        "size_bytes": size_bytes,
    }


@router.get("/pandals/{pandal_id}/documents")
def list_pandal_documents(pandal_id: str, user: dict = Depends(require_user)):
    with _db() as connection:
        pandal = connection.execute("SELECT owner_user_id FROM pandals WHERE id = %s", (pandal_id,)).fetchone()
        if not pandal:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        if user["role"] == "organiser" and pandal[0] != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized to view documents for this pandal.")
        rows = connection.execute(
            """
            SELECT id, doc_type, original_filename, content_type, size_bytes, created_at
            FROM pandal_documents WHERE pandal_id = %s ORDER BY created_at DESC
            """,
            (pandal_id,),
        ).fetchall()
    return {
        "documents": [
            {
                "id": r[0],
                "doc_type": r[1],
                "original_filename": r[2],
                "content_type": r[3],
                "size_bytes": r[4],
                "created_at": r[5].isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/documents/{doc_id}/download")
def download_document(doc_id: str, user: dict = Depends(require_user)):
    with _db() as connection:
        row = connection.execute(
            """
            SELECT d.object_key, d.content_type, d.original_filename, p.owner_user_id, d.pandal_id
            FROM pandal_documents d JOIN pandals p ON p.id = d.pandal_id
            WHERE d.id = %s
            """,
            (doc_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Document not found.")
        if user["role"] == "organiser" and row[3] != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized.")
        write_audit_log(connection, user, "DOCUMENT_DOWNLOADED", "pandal", row[4], {"doc_id": doc_id, "filename": row[2]})
        connection.commit()
    bucket = os.environ.get("MINIO_BUCKET", "festival-media")
    client = _s3_client()
    try:
        obj = client.get_object(Bucket=bucket, Key=row[0])
        return StreamingResponse(
            obj["Body"],
            media_type=row[1],
            headers={"Content-Disposition": f'inline; filename="{_safe_filename(row[2])}"'},
        )
    except (BotoCoreError, ClientError) as error:
        raise HTTPException(status_code=404, detail="Stored file not found.") from error


def _stream_minio_key(object_key: str | None, fallback_name: str):
    if not object_key:
        raise HTTPException(status_code=404, detail="No photo is attached.")
    bucket = os.environ.get("MINIO_BUCKET", "festival-media")
    client = _s3_client()
    try:
        obj = client.get_object(Bucket=bucket, Key=object_key)
        ctype = obj.get("ContentType") or "image/jpeg"
        return StreamingResponse(
            obj["Body"],
            media_type=ctype,
            headers={"Content-Disposition": f'inline; filename="{_safe_filename(fallback_name)}"'},
        )
    except (BotoCoreError, ClientError) as error:
        raise HTTPException(status_code=404, detail="Stored photo not found.") from error


@router.get("/pandals/{pandal_id}/verification-photo")
def get_verification_photo(pandal_id: str, user: dict = Depends(require_user)):
    with _db() as connection:
        row = connection.execute(
            "SELECT verification_photo_key, owner_user_id FROM pandals WHERE id = %s",
            (pandal_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        if user["role"] == "organiser" and row[1] != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized.")
        write_audit_log(connection, user, "VERIFICATION_PHOTO_VIEWED", "pandal", pandal_id)
        connection.commit()
    return _stream_minio_key(row[0], f"verification-{pandal_id}.jpg")


@router.get("/inspections/{inspection_id}/photo")
def get_inspection_photo(inspection_id: str, user: dict = Depends(require_user)):
    with _db() as connection:
        row = connection.execute(
            """
            SELECT i.photo_object_key, p.owner_user_id
            FROM safety_inspections i JOIN pandals p ON p.id = i.pandal_id
            WHERE i.id = %s
            """,
            (inspection_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Inspection not found.")
        if user["role"] == "organiser" and row[1] != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized.")
        write_audit_log(connection, user, "INSPECTION_PHOTO_VIEWED", "inspection", inspection_id)
        connection.commit()
    return _stream_minio_key(row[0], f"inspection-{inspection_id}.jpg")


@router.get("/grievances/{grievance_id}/photo")
def get_grievance_photo(grievance_id: str, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute("SELECT photo_object_key FROM grievances WHERE id = %s", (grievance_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Grievance not found.")
        write_audit_log(connection, user, "GRIEVANCE_PHOTO_VIEWED", "grievance", grievance_id)
        connection.commit()
    return _stream_minio_key(row[0], f"grievance-{grievance_id}.jpg")


class PandalResubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=160)
    address: str | None = Field(default=None, max_length=240)
    event_timings: str | None = Field(default=None, max_length=120)
    expected_crowd: int | None = Field(default=None, ge=0, le=500000)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    has_dj: bool | None = None
    landowner_noc_uploaded: bool | None = None


@router.patch("/pandals/{pandal_id}")
async def update_and_resubmit_pandal(
    pandal_id: str,
    body: PandalResubmitRequest,
    user: dict = Depends(require_user),
):
    with _db() as connection:
        row = connection.execute(
            """
            SELECT p.owner_user_id, p.official_number, p.name, a.id, a.status, ST_Y(p.geom), ST_X(p.geom)
            FROM pandals p LEFT JOIN applications a ON a.pandal_id = p.id
            WHERE p.id = %s
            """,
            (pandal_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        if user["role"] == "organiser" and row[0] != user["id"]:
            raise HTTPException(status_code=403, detail="You can edit only your own pandal.")
        if user["role"] == "organiser" and row[4] not in ("modification_requested", "pending"):
            raise HTTPException(status_code=409, detail="Approved or rejected applications cannot be modified directly.")

        new_lat = body.lat if body.lat is not None else row[5]
        new_lon = body.lon if body.lon is not None else row[6]
        connection.execute(
            """
            UPDATE pandals
            SET name = COALESCE(%s, name),
                address = COALESCE(%s, address),
                event_timings = COALESCE(%s, event_timings),
                expected_crowd = COALESCE(%s, expected_crowd),
                has_dj = COALESCE(%s, has_dj),
                landowner_noc_uploaded = COALESCE(%s, landowner_noc_uploaded),
                geom = ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                verification_status = CASE WHEN (%s IS NOT NULL OR %s IS NOT NULL) THEN 'unverified' ELSE verification_status END
            WHERE id = %s
            """,
            (
                body.name.strip() if body.name else None,
                body.address.strip() if body.address is not None else None,
                body.event_timings.strip() if body.event_timings is not None else None,
                body.expected_crowd,
                body.has_dj,
                body.landowner_noc_uploaded,
                new_lon,
                new_lat,
                body.lat,
                body.lon,
                pandal_id,
            ),
        )
        if row[3] and row[4] == "modification_requested":
            connection.execute(
                "UPDATE applications SET status = 'pending', officer_remarks = 'Resubmitted by organiser for re-review.', updated_at = now() WHERE id = %s",
                (row[3],),
            )
        write_audit_log(connection, user, "PANDAL_RESUBMITTED", "pandal", pandal_id, {"official_number": row[1]})
        alert = _create_alert(
            connection,
            "APPLICATION_RESUBMITTED",
            "info",
            f"Application Resubmitted: {row[1]}",
            f"{body.name or row[2]} updated and resubmitted by {user['full_name']}.",
            "application",
            row[3] or pandal_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {"pandal_id": pandal_id, "official_number": row[1], "application_status": "pending"}


@router.post("/certificates/{certificate_id}/revoke")
async def revoke_certificate(certificate_id: str, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            """
            UPDATE permission_certificates SET revoked = TRUE
            WHERE id = %s
            RETURNING id, payload
            """,
            (certificate_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Certificate not found.")
        off_num = (row[1] or {}).get("official_number", certificate_id)
        write_audit_log(connection, user, "CERTIFICATE_REVOKED", "certificate", certificate_id, {"official_number": off_num})
        alert = _create_alert(
            connection,
            "CERTIFICATE_REVOKED",
            "critical",
            f"QR Certificate Revoked: {off_num}",
            f"Permission certificate revoked by {user['full_name']}. Field checks will now reject this QR.",
            "certificate",
            certificate_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {"certificate_id": certificate_id, "revoked": True}


class ApplicationDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["approved", "rejected", "modification_requested"]
    remarks: str = Field(default="", max_length=1000)


@router.get("/applications")
def list_platform_applications(
    status: str | None = Query(default=None),
    user: dict = Depends(require_user),
):
    clauses = ["p.is_simulation IS FALSE"]
    params: list = []
    if user["role"] == "organiser":
        clauses.append("p.owner_user_id = %s")
        params.append(user["id"])
    if status:
        clauses.append("a.status = %s")
        params.append(status)

    where_sql = " AND ".join(clauses)
    with _db() as connection:
        rows = connection.execute(
            f"""
            SELECT a.id, a.status, a.officer_remarks, a.decided_by, a.decided_at, a.created_at,
                   p.id, p.official_number, p.station_code, p.name, p.committee_name,
                   p.category, p.category_suggested, p.expected_crowd,
                   p.land_type, p.is_disputed, p.landowner_noc_uploaded, p.has_dj,
                   p.verification_status, p.immersion_day_wave, p.installation_date, p.immersion_date,
                   (SELECT id FROM permission_certificates c WHERE c.application_id = a.id AND c.revoked IS FALSE LIMIT 1),
                   (SELECT COUNT(*) FROM pandal_documents d WHERE d.pandal_id = p.id)
            FROM applications a
            JOIN pandals p ON p.id = a.pandal_id
            WHERE {where_sql}
            ORDER BY a.created_at DESC
            """,
            params,
        ).fetchall()
        clearances_rows = connection.execute(
            "SELECT application_id, department, status, remarks FROM application_clearances"
        ).fetchall()

    cl_map: dict[str, dict] = {}
    for cr in clearances_rows:
        cl_map.setdefault(cr[0], {})[cr[1]] = {"status": cr[2], "remarks": cr[3]}

    return {
        "applications": [
            {
                "id": r[0],
                "status": r[1],
                "officer_remarks": r[2],
                "decided_by": r[3],
                "decided_at": r[4].isoformat() if r[4] else None,
                "created_at": r[5].isoformat(),
                "pandal_id": r[6],
                "official_number": r[7],
                "station_code": r[8],
                "name": r[9],
                "committee_name": r[10],
                "category": r[11],
                "category_suggested": r[12],
                "expected_crowd": r[13],
                "land_type": r[14],
                "is_disputed": r[15],
                "landowner_noc_uploaded": r[16],
                "has_dj": r[17],
                "verification_status": r[18],
                "immersion_day_wave": r[19],
                "installation_date": r[20].isoformat() if r[20] else None,
                "immersion_date": r[21].isoformat() if r[21] else None,
                "certificate_id": r[22],
                "document_count": r[23],
                "clearances": cl_map.get(r[0], {}),
            }
            for r in rows
        ]
    }


@router.post("/applications/{application_id}/decision")
async def decide_application(
    application_id: str,
    body: ApplicationDecision,
    user: dict = Depends(require_user),
):
    require_roles(user, ("admin", "officer"))
    alert = None
    with _db() as connection:
        app_row = connection.execute(
            """
            SELECT a.id, a.status, p.id, p.official_number, p.name, p.category, p.is_disputed, p.land_type, p.landowner_noc_uploaded
            FROM applications a JOIN pandals p ON p.id = a.pandal_id
            WHERE a.id = %s
            FOR UPDATE OF a
            """,
            (application_id,),
        ).fetchone()
        if not app_row:
            raise HTTPException(status_code=404, detail="Application not found.")
        if body.decision == "approved" and app_row[6]:
            raise HTTPException(status_code=409, detail="Cannot approve while land status is disputed.")
        if body.decision == "approved" and app_row[7] == "Private" and not app_row[8]:
            raise HTTPException(status_code=409, detail="Upload landowner NOC before approval.")

        connection.execute(
            """
            UPDATE applications
            SET status = %s, officer_remarks = %s, decided_by = %s, decided_at = now(), updated_at = now()
            WHERE id = %s
            """,
            (body.decision, body.remarks.strip(), user["full_name"], application_id),
        )
        if body.decision == "approved":
            for dept in DEPARTMENTS:
                connection.execute(
                    """
                    UPDATE application_clearances SET status = 'approved', updated_at = now()
                    WHERE application_id = %s AND department = %s AND status = 'pending'
                    """,
                    (application_id, dept),
                )
        cert_id = None
        qr_data = None
        if body.decision == "approved":
            existing_cert = connection.execute(
                "SELECT id, payload, signature FROM permission_certificates WHERE application_id = %s",
                (application_id,),
            ).fetchone()
            if existing_cert:
                cert_id = existing_cert[0]
                qr_data, _ = _signed_certificate(existing_cert[1])
            else:
                cert_id = str(uuid.uuid4())
                payload = {
                    "certificate_id": cert_id,
                    "title": "Consolidated Festival NOC & Permission QR",
                    "application_id": application_id,
                    "pandal_id": app_row[2],
                    "official_number": app_row[3],
                    "pandal_name": app_row[4],
                    "sensitivity_category": app_row[5],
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
            {"official_number": app_row[3], "remarks": body.remarks.strip(), "certificate_id": cert_id},
        )
        alert = _create_alert(
            connection,
            "APPLICATION_DECISION",
            "info" if body.decision == "approved" else "warning",
            f"Application {body.decision.replace('_', ' ').title()}",
            f"{app_row[3]} ({app_row[4]}) marked {body.decision} by {user['full_name']}.",
            "application",
            application_id,
        )
        connection.commit()

    if alert:
        await ops_events.broadcast(alert)
    return {
        "application_id": application_id,
        "status": body.decision,
        "certificate_id": cert_id,
        "qr_data": qr_data,
    }


@router.get("/applications/track/{ref}")
def track_application(ref: str):
    cleaned = ref.strip().upper()
    with _db() as connection:
        row = connection.execute(
            """
            SELECT p.official_number, p.name, p.station_code, p.category,
                   p.verification_status, a.id, a.status, a.officer_remarks, a.decided_at,
                   (SELECT id FROM permission_certificates c WHERE c.application_id = a.id AND c.revoked IS FALSE LIMIT 1)
            FROM pandals p JOIN applications a ON a.pandal_id = p.id
            WHERE UPPER(p.official_number) = %s OR a.id = %s
            LIMIT 1
            """,
            (cleaned, ref.strip()),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="No application found for that ID or official number.")
    return {
        "official_number": row[0],
        "pandal_name": row[1],
        "station_code": row[2],
        "category": row[3],
        "verification_status": row[4],
        "application_id": row[5],
        "status": row[6],
        "officer_remarks": row[7],
        "decided_at": row[8].isoformat() if row[8] else None,
        "certificate_id": row[9],
    }


@router.get("/certificates/verify")
def verify_qr_certificate(qr: str = Query(min_length=5)):
    raw = qr.strip()
    if not raw.startswith("NOC1."):
        # Try looking up directly by certificate UUID or official number
        with _db() as connection:
            row = connection.execute(
                """
                SELECT c.id, c.payload, c.revoked, c.issued_at
                FROM permission_certificates c
                JOIN applications a ON a.id = c.application_id
                JOIN pandals p ON p.id = a.pandal_id
                WHERE c.id = %s OR UPPER(p.official_number) = %s
                LIMIT 1
                """,
                (raw, raw.upper()),
            ).fetchone()
        if not row:
            return {"valid": False, "reason": "Certificate not found in registry."}
        return {
            "valid": not row[2],
            "revoked": row[2],
            "reason": "Revoked certificate." if row[2] else "Verified against official registry.",
            "payload": row[1],
            "issued_at": row[3].isoformat(),
        }

    parts = raw.split(".")
    if len(parts) != 3:
        return {"valid": False, "reason": "Malformed NOC QR token."}
    try:
        pad = lambda s: s + "=" * (-len(s) % 4)
        payload_bytes = base64.urlsafe_b64decode(pad(parts[1]).encode("ascii"))
        supplied_sig = parts[2]
        expected_sig_bytes = hmac.new(_certificate_secret(), payload_bytes, "sha256").digest()
        expected_sig = base64.urlsafe_b64encode(expected_sig_bytes).decode("ascii").rstrip("=")
        if not hmac.compare_digest(supplied_sig, expected_sig):
            return {"valid": False, "reason": "Invalid cryptographic signature — possible tampering or duplication."}
        payload = json.loads(payload_bytes.decode("utf-8"))
        cert_id = payload.get("certificate_id")
        with _db() as connection:
            row = connection.execute(
                "SELECT revoked, signature FROM permission_certificates WHERE id = %s",
                (cert_id,),
            ).fetchone()
        if not row:
            return {"valid": False, "reason": "Signature valid but certificate ID not found in registry."}
        if row[0]:
            return {"valid": False, "revoked": True, "reason": "Certificate has been revoked.", "payload": payload}
        if not hmac.compare_digest(row[1], supplied_sig):
            return {"valid": False, "reason": "Signature does not match stored issuance record."}
        return {"valid": True, "revoked": False, "reason": "Authentic HMAC-SHA256 signed permission certificate.", "payload": payload}
    except Exception:
        return {"valid": False, "reason": "Could not decode or verify QR payload."}


# ============================================================
# Module 2: Location Verification
# ============================================================

@router.post("/pandals/{pandal_id}/verify")
async def verify_pandal_location(
    pandal_id: str,
    verification_status: Annotated[Literal["verified", "flagged"], Form()],
    field_lat: Annotated[float, Form(ge=-90, le=90)],
    field_lon: Annotated[float, Form(ge=-180, le=180)],
    notes: Annotated[str, Form(max_length=1000)] = "",
    photo: UploadFile | None = File(default=None),
    user: dict = Depends(require_user),
):
    require_roles(user, ("admin", "officer"))
    photo_key = None
    if photo and photo.filename:
        photo_key, _, _ = await _upload_document(photo, f"verifications/{pandal_id}")

    with _db() as connection:
        row = connection.execute(
            "SELECT official_number, ST_Y(geom), ST_X(geom), name FROM pandals WHERE id = %s",
            (pandal_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        drift_m = _haversine_m(row[1], row[2], field_lat, field_lon)
        connection.execute(
            """
            UPDATE pandals
            SET verification_status = %s,
                verified_by = %s,
                verified_lat = %s,
                verified_lon = %s,
                verified_at = now(),
                verification_notes = %s,
                verification_photo_key = COALESCE(%s, verification_photo_key)
            WHERE id = %s
            """,
            (verification_status, user["full_name"], field_lat, field_lon, notes.strip(), photo_key, pandal_id),
        )
        write_audit_log(
            connection,
            user,
            f"LOCATION_{verification_status.upper()}",
            "pandal",
            pandal_id,
            {"official_number": row[0], "gps_drift_m": drift_m, "notes": notes.strip()},
        )
        alert = None
        if verification_status == "flagged" or drift_m > 50:
            alert = _create_alert(
                connection,
                "LOCATION_MISMATCH",
                "warning",
                "Pandal Location Verification Flagged",
                f"{row[0]} ({row[3]}) field GPS differs by {drift_m} m from submitted pin.",
                "pandal",
                pandal_id,
            )
        connection.commit()

    if alert:
        await ops_events.broadcast(alert)
    return {
        "pandal_id": pandal_id,
        "official_number": row[0],
        "verification_status": verification_status,
        "gps_drift_m": drift_m,
        "photo_uploaded": photo_key is not None,
    }


# ============================================================
# Module 3: Procession Route Planning & Immersion Management
# ============================================================

class ProcessionPlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pandal_id: str
    start_name: str = Field(min_length=2, max_length=160)
    end_name: str = Field(min_length=2, max_length=160)
    start: Coordinate
    stops: list[Coordinate] = Field(default_factory=list, max_length=5)
    end: Coordinate
    immersion_point_id: str | None = None
    scheduled_start: datetime | None = None
    has_dj: bool = False


class ProcessionReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approval_status: Literal["approved", "rejected", "modification_requested"]
    review_remarks: str = Field(default="", max_length=1000)
    alt_route_notes: str = Field(default="", max_length=1000)


@router.get("/processions")
def list_platform_processions(user: dict | None = Depends(get_optional_user)):
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT pr.id, pr.pandal_id, p.official_number, p.name, p.station_code,
                   pr.start_name, pr.end_name, pr.scheduled_start, pr.estimated_duration_min,
                   pr.has_dj, pr.status, pr.approval_status, pr.reviewed_by, pr.review_remarks,
                   pr.distance_m, pr.alt_route_notes, pr.sensitive_zone_status, pr.congestion_note,
                   ST_AsGeoJSON(pr.route_geom), pr.immersion_point_id,
                   ip.name, pr.alt_route_geojson, pr.restriction_warnings,
                   pr.nearby_facilities, pr.waypoints_json,
                   (SELECT COUNT(*) FROM route_shares rs WHERE rs.procession_id = pr.id) AS share_count,
                   ST_Y(pr.last_point) AS live_lat, ST_X(pr.last_point) AS live_lon,
                   pr.last_seen_at, pr.off_route_flag, pr.last_off_route_m,
                   (SELECT COUNT(*) FROM procession_track_points tp WHERE tp.procession_id = pr.id) AS track_count
            FROM processions pr
            JOIN pandals p ON p.id = pr.pandal_id
            LEFT JOIN immersion_points ip ON ip.id = pr.immersion_point_id
            ORDER BY pr.last_seen_at DESC NULLS LAST, pr.created_at DESC
            LIMIT 200
            """
        ).fetchall()
    return {
        "processions": [
            {
                "id": r[0],
                "pandal_id": r[1],
                "official_number": r[2],
                "pandal_name": r[3],
                "station_code": r[4],
                "start_name": r[5] or r[3],
                "end_name": r[6] or (r[20] or "Immersion Point"),
                "scheduled_start": r[7].isoformat() if r[7] else None,
                "estimated_duration_min": r[8],
                "has_dj": r[9],
                "status": r[10],
                "approval_status": r[11],
                "reviewed_by": r[12],
                "review_remarks": r[13],
                "distance_m": r[14],
                "alt_route_notes": r[15],
                "sensitive_zone_status": r[16],
                "congestion_note": r[17],
                "route_geometry": json.loads(r[18]) if r[18] else None,
                "immersion_point_id": r[19],
                "immersion_point_name": r[20],
                "alt_route_geometry": r[21],
                "restriction_warnings": r[22] or [],
                "nearby_facilities": r[23] or [],
                "waypoints": r[24] or [],
                "share_count": r[25],
                "live_lat": float(r[26]) if r[26] is not None else None,
                "live_lon": float(r[27]) if r[27] is not None else None,
                "last_seen_at": r[28].isoformat() if r[28] else None,
                "off_route_flag": bool(r[29]),
                "last_off_route_m": float(r[30]) if r[30] is not None else None,
                "track_count": int(r[31] or 0),
            }
            for r in rows
        ]
    }


@router.post("/processions", status_code=201)
async def plan_procession(
    body: ProcessionPlanRequest,
    user: dict = Depends(require_user),
):
    snapped = await fetch_snapped_route(
        RouteRequest(start=body.start, end=body.end, stops=body.stops)
    )
    procession_id = str(uuid.uuid4())
    est_min = max(15, round(snapped["distance_m"] / 50.0))  # ~3 km/h procession pace

    with _db() as connection:
        pandal = connection.execute(
            "SELECT id, official_number, name, owner_user_id FROM pandals WHERE id = %s",
            (body.pandal_id,),
        ).fetchone()
        if not pandal:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        if user["role"] == "organiser" and pandal[3] != user["id"]:
            raise HTTPException(status_code=403, detail="You can submit routes only for your own pandal.")

        analysis = analyze_route_full(connection, snapped["geometry"])
        zone_check = analysis["sensitive_zone_check"]
        congestion_note = analysis["congestion_note"]

        connection.execute(
            """
            INSERT INTO processions (
                id, pandal_id, route_geom, route_geojson, has_dj, status,
                start_name, end_name, waypoints_json, scheduled_start, estimated_duration_min,
                approval_status, submitted_by, immersion_point_id, distance_m,
                sensitive_zone_status, congestion_note, restriction_warnings, nearby_facilities
            )
            VALUES (
                %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), %s, %s, 'queued',
                %s, %s, %s, %s, %s,
                'pending', %s, %s, %s, %s, %s, %s, %s
            )
            """,
            (
                procession_id,
                body.pandal_id,
                json.dumps(snapped["geometry"]),
                Jsonb(snapped["geometry"]),
                body.has_dj,
                body.start_name.strip(),
                body.end_name.strip(),
                Jsonb([p.model_dump() for p in body.stops]),
                body.scheduled_start,
                est_min,
                user["id"],
                body.immersion_point_id,
                snapped["distance_m"],
                zone_check["status"],
                congestion_note,
                Jsonb(analysis["road_restrictions"]),
                Jsonb(analysis["nearby_facilities"]),
            ),
        )
        write_audit_log(
            connection,
            user,
            "PROCESSION_SUBMITTED",
            "procession",
            procession_id,
            {
                "official_number": pandal[1],
                "distance_m": snapped["distance_m"],
                "zone_status": zone_check["status"],
                "restrictions_hit": len(analysis["road_restrictions"]),
            },
        )
        alert_severity = "critical" if analysis["road_restrictions"] else ("warning" if zone_check["status"] == "alert" else "info")
        alert = _create_alert(
            connection,
            "PROCESSION_SUBMITTED",
            alert_severity,
            f"Procession Route Submitted: {pandal[1]}",
            f"{pandal[2]} route ({round(snapped['distance_m'])} m, {len(analysis['road_restrictions'])} restriction(s), {len(zone_check['zones'])} sensitive zone(s)).",
            "procession",
            procession_id,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {
        "procession_id": procession_id,
        "official_number": pandal[1],
        "distance_m": snapped["distance_m"],
        "estimated_duration_min": est_min,
        "route_geometry": snapped["geometry"],
        "step_names": snapped.get("step_names", []),
        **analysis,
    }


@router.post("/processions/{procession_id}/review")
async def review_procession(
    procession_id: str,
    body: ProcessionReviewRequest,
    user: dict = Depends(require_user),
):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            """
            UPDATE processions
            SET approval_status = %s,
                reviewed_by = %s,
                review_remarks = %s,
                alt_route_notes = CASE WHEN %s <> '' THEN %s ELSE alt_route_notes END
            WHERE id = %s
            RETURNING id, pandal_id
            """,
            (
                body.approval_status,
                user["full_name"],
                body.review_remarks.strip(),
                body.alt_route_notes.strip(),
                body.alt_route_notes.strip(),
                procession_id,
            ),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Procession not found.")
        write_audit_log(
            connection,
            user,
            f"PROCESSION_{body.approval_status.upper()}",
            "procession",
            procession_id,
            {"remarks": body.review_remarks.strip()},
        )
        connection.commit()
    await ops_events.broadcast(
        {
            "type": "PROCESSION_REVIEWED",
            "severity": "info" if body.approval_status == "approved" else "warning",
            "title": f"Procession {body.approval_status.replace('_', ' ').title()}",
            "message": f"Route review updated by {user['full_name']}.",
            "entity_id": procession_id,
        }
    )
    return {"procession_id": procession_id, "approval_status": body.approval_status}


class ImmersionPointCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=160)
    water_body: str = Field(min_length=2, max_length=120)
    station_code: str | None = Field(default=None, pattern=r"^[A-Z0-9]{2,8}$")
    lat: float = Field(ge=13.85, le=14.05)
    lon: float = Field(ge=75.48, le=75.68)
    capacity_per_slot: int = Field(default=10, ge=1, le=200)
    facilities: list[str] = Field(default_factory=list)


@router.post("/immersion-points", status_code=201)
def create_immersion_point(body: ImmersionPointCreate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    pid = f"imm-{uuid.uuid4()}"
    with _db() as connection:
        connection.execute(
            """
            INSERT INTO immersion_points
                (id, name, water_body, station_code, lat, lon, geom, capacity_per_slot, facilities, data_source, verification_status, verified_by)
            VALUES (%s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, 'officer_entered', 'verified', %s)
            """,
            (pid, body.name.strip(), body.water_body.strip(), body.station_code, body.lat, body.lon, body.lon, body.lat, body.capacity_per_slot, Jsonb(body.facilities), user["full_name"]),
        )
        write_audit_log(connection, user, "IMMERSION_POINT_CREATED", "immersion_point", pid, {"name": body.name})
        connection.commit()
    return {"id": pid, "name": body.name.strip()}


@router.patch("/immersion-points/{point_id}/verify")
def verify_immersion_point(point_id: str, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            "UPDATE immersion_points SET verification_status = 'verified', verified_by = %s WHERE id = %s RETURNING name",
            (user["full_name"], point_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Immersion point not found.")
        write_audit_log(connection, user, "IMMERSION_POINT_VERIFIED", "immersion_point", point_id, {"name": row[0]})
        connection.commit()
    return {"id": point_id, "verification_status": "verified", "verified_by": user["full_name"]}


class ImmersionSlotCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    immersion_point_id: str
    pandal_id: str
    slot_date: date
    start_time: str = Field(min_length=4, max_length=10)
    end_time: str = Field(min_length=4, max_length=10)
    notes: str = Field(default="", max_length=500)


class ImmersionSlotUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["scheduled", "in_transit", "immersed", "cancelled"]
    notes: str = Field(default="", max_length=500)


@router.get("/immersion-slots")
def list_immersion_slots():
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT s.id, s.immersion_point_id, ip.name, ip.capacity_per_slot,
                   s.pandal_id, p.official_number, p.name, p.immersion_day_wave,
                   s.slot_date, s.start_time, s.end_time, s.status, s.notes
            FROM immersion_slots s
            JOIN immersion_points ip ON ip.id = s.immersion_point_id
            JOIN pandals p ON p.id = s.pandal_id
            ORDER BY s.slot_date, s.start_time
            """
        ).fetchall()
    return {
        "slots": [
            {
                "id": r[0],
                "immersion_point_id": r[1],
                "immersion_point_name": r[2],
                "capacity_per_slot": r[3],
                "pandal_id": r[4],
                "official_number": r[5],
                "pandal_name": r[6],
                "wave": r[7],
                "slot_date": r[8].isoformat(),
                "start_time": r[9],
                "end_time": r[10],
                "status": r[11],
                "notes": r[12],
            }
            for r in rows
        ]
    }


@router.post("/immersion-slots", status_code=201)
def schedule_immersion_slot(body: ImmersionSlotCreate, user: dict = Depends(require_user)):
    sid = str(uuid.uuid4())
    with _db() as connection:
        point = connection.execute(
            "SELECT capacity_per_slot, name FROM immersion_points WHERE id = %s",
            (body.immersion_point_id,),
        ).fetchone()
        if not point:
            raise HTTPException(status_code=404, detail="Immersion point not found.")
        current_count = connection.execute(
            """
            SELECT COUNT(*) FROM immersion_slots
            WHERE immersion_point_id = %s AND slot_date = %s AND start_time = %s AND status <> 'cancelled'
            """,
            (body.immersion_point_id, body.slot_date, body.start_time),
        ).fetchone()[0]
        if current_count >= point[0]:
            raise HTTPException(status_code=409, detail=f"{point[1]} has reached slot capacity ({point[0]}).")
        connection.execute(
            """
            INSERT INTO immersion_slots (id, immersion_point_id, pandal_id, slot_date, start_time, end_time, status, notes)
            VALUES (%s, %s, %s, %s, %s, %s, 'scheduled', %s)
            """,
            (sid, body.immersion_point_id, body.pandal_id, body.slot_date, body.start_time, body.end_time, body.notes.strip()),
        )
        write_audit_log(connection, user, "IMMERSION_SLOT_SCHEDULED", "immersion_slot", sid, {"point": point[1], "date": body.slot_date.isoformat()})
        connection.commit()
    return {"id": sid, "status": "scheduled"}


@router.patch("/immersion-slots/{slot_id}")
def update_immersion_slot(slot_id: str, body: ImmersionSlotUpdate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            "UPDATE immersion_slots SET status = %s, notes = CASE WHEN %s <> '' THEN %s ELSE notes END WHERE id = %s RETURNING id",
            (body.status, body.notes.strip(), body.notes.strip(), slot_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Immersion slot not found.")
        write_audit_log(connection, user, "IMMERSION_SLOT_UPDATED", "immersion_slot", slot_id, {"status": body.status})
        connection.commit()
    return {"id": slot_id, "status": body.status}


# ============================================================
# Module 4: Safety Inspections & Compliance Tracking
# ============================================================

@router.get("/inspections")
def list_inspections(user: dict = Depends(require_user)):
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT i.id, i.pandal_id, p.official_number, p.name, p.station_code,
                   i.inspector_name, i.electrical_status, i.fire_status,
                   i.structural_status, i.crowd_status, i.checklist,
                   i.overall_status, i.observations, i.ai_preliminary_note,
                   i.lat, i.lon, i.inspected_at, i.photo_object_key IS NOT NULL
            FROM safety_inspections i
            JOIN pandals p ON p.id = i.pandal_id
            ORDER BY i.inspected_at DESC
            LIMIT 300
            """
        ).fetchall()
    return {
        "inspections": [
            {
                "id": r[0],
                "pandal_id": r[1],
                "official_number": r[2],
                "pandal_name": r[3],
                "station_code": r[4],
                "inspector_name": r[5],
                "electrical_status": r[6],
                "fire_status": r[7],
                "structural_status": r[8],
                "crowd_status": r[9],
                "checklist": r[10] or {},
                "overall_status": r[11],
                "observations": r[12],
                "ai_preliminary_note": r[13],
                "lat": r[14],
                "lon": r[15],
                "inspected_at": r[16].isoformat(),
                "has_photo": r[17],
            }
            for r in rows
        ]
    }


@router.post("/inspections", status_code=201)
async def create_inspection(
    pandal_id: Annotated[str, Form()],
    electrical_status: Annotated[Literal["pass", "warn", "fail"], Form()],
    fire_status: Annotated[Literal["pass", "warn", "fail"], Form()],
    structural_status: Annotated[Literal["pass", "warn", "fail"], Form()],
    crowd_status: Annotated[Literal["pass", "warn", "fail"], Form()],
    observations: Annotated[str, Form(max_length=2000)] = "",
    lat: Annotated[float | None, Form()] = None,
    lon: Annotated[float | None, Form()] = None,
    photo: UploadFile | None = File(default=None),
    user: dict = Depends(require_user),
):
    require_roles(user, ("admin", "officer"))
    statuses = [electrical_status, fire_status, structural_status, crowd_status]
    if "fail" in statuses:
        overall = "fail"
    elif "warn" in statuses:
        overall = "deficiencies_found"
    else:
        overall = "pass"

    photo_key = None
    if photo and photo.filename:
        photo_key, _, _ = await _upload_document(photo, f"inspections/{pandal_id}")

    flagged_cats = [
        name for name, val in [
            ("electrical", electrical_status),
            ("fire", fire_status),
            ("structural", structural_status),
            ("crowd", crowd_status),
        ] if val != "pass"
    ]
    ai_note = ""
    if flagged_cats:
        ai_note = (
            f"Preliminary automated summary: {', '.join(flagged_cats)} checklist item(s) flagged. "
            "Requires final officer verification before compliance sign-off."
        )
    elif photo_key:
        ai_note = "Inspection photograph archived. Officer verified all checklist domains as pass."

    inspection_id = str(uuid.uuid4())
    alert = None
    with _db() as connection:
        pandal = connection.execute("SELECT official_number, name FROM pandals WHERE id = %s", (pandal_id,)).fetchone()
        if not pandal:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        connection.execute(
            """
            INSERT INTO safety_inspections (
                id, pandal_id, inspector_user_id, inspector_name,
                electrical_status, fire_status, structural_status, crowd_status,
                checklist, overall_status, observations, ai_preliminary_note,
                photo_object_key, lat, lon
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                inspection_id,
                pandal_id,
                user["id"],
                user["full_name"],
                electrical_status,
                fire_status,
                structural_status,
                crowd_status,
                Jsonb({
                    "electrical_ok": electrical_status == "pass",
                    "fire_ok": fire_status == "pass",
                    "structural_ok": structural_status == "pass",
                    "crowd_ok": crowd_status == "pass",
                }),
                overall,
                observations.strip(),
                ai_note,
                photo_key,
                lat,
                lon,
            ),
        )
        if overall != "pass":
            for cat in flagged_cats:
                ca_id = str(uuid.uuid4())
                connection.execute(
                    """
                    INSERT INTO corrective_actions
                        (id, inspection_id, pandal_id, category, issue_summary, status, updated_by)
                    VALUES (%s, %s, %s, %s, %s, 'open', %s)
                    """,
                    (
                        ca_id,
                        inspection_id,
                        pandal_id,
                        cat,
                        observations.strip()[:280] or f"Resolve {cat} safety deficiency flagged during inspection.",
                        user["full_name"],
                    ),
                )
            alert = _create_alert(
                connection,
                "INSPECTION_DEFICIENCY",
                "critical" if overall == "fail" else "warning",
                f"Safety Deficiency: {pandal[0]}",
                f"{pandal[1]} flagged for {', '.join(flagged_cats)} during inspection by {user['full_name']}.",
                "inspection",
                inspection_id,
            )
        write_audit_log(
            connection,
            user,
            "SAFETY_INSPECTION_RECORDED",
            "inspection",
            inspection_id,
            {"official_number": pandal[0], "overall_status": overall, "flagged": flagged_cats},
        )
        connection.commit()

    if alert:
        await ops_events.broadcast(alert)
    return {"id": inspection_id, "overall_status": overall, "ai_preliminary_note": ai_note}


@router.get("/compliance")
def get_compliance_overview(user: dict = Depends(require_user)):
    with _db() as connection:
        pandal_rows = connection.execute(
            """
            SELECT p.id, p.official_number, p.name, p.station_code, p.category,
                   i.overall_status, i.inspected_at
            FROM pandals p
            LEFT JOIN LATERAL (
                SELECT overall_status, inspected_at
                FROM safety_inspections s WHERE s.pandal_id = p.id
                ORDER BY s.inspected_at DESC LIMIT 1
            ) i ON TRUE
            WHERE p.is_simulation IS FALSE
            ORDER BY p.official_number
            """
        ).fetchall()
        ca_rows = connection.execute(
            """
            SELECT c.id, c.inspection_id, c.pandal_id, p.official_number, p.name,
                   c.category, c.issue_summary, c.action_taken, c.status, c.due_date, c.updated_by, c.updated_at
            FROM corrective_actions c
            JOIN pandals p ON p.id = c.pandal_id
            ORDER BY CASE c.status WHEN 'open' THEN 0 WHEN 'submitted' THEN 1 WHEN 'verified' THEN 2 ELSE 3 END, c.updated_at DESC
            """
        ).fetchall()

    return {
        "pandals": [
            {
                "pandal_id": r[0],
                "official_number": r[1],
                "name": r[2],
                "station_code": r[3],
                "category": r[4],
                "latest_status": r[5] or "pending_inspection",
                "last_inspected_at": r[6].isoformat() if r[6] else None,
            }
            for r in pandal_rows
        ],
        "corrective_actions": [
            {
                "id": r[0],
                "inspection_id": r[1],
                "pandal_id": r[2],
                "official_number": r[3],
                "pandal_name": r[4],
                "category": r[5],
                "issue_summary": r[6],
                "action_taken": r[7],
                "status": r[8],
                "due_date": r[9].isoformat() if r[9] else None,
                "updated_by": r[10],
                "updated_at": r[11].isoformat(),
            }
            for r in ca_rows
        ],
    }


class CorrectiveActionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["open", "submitted", "verified", "closed"]
    action_taken: str = Field(default="", max_length=1000)


@router.patch("/corrective-actions/{action_id}")
async def update_corrective_action(
    action_id: str,
    body: CorrectiveActionUpdate,
    user: dict = Depends(require_user),
):
    if user["role"] == "organiser" and body.status in ("verified", "closed"):
        raise HTTPException(status_code=403, detail="Only officers can verify or close corrective actions.")
    with _db() as connection:
        row = connection.execute(
            """
            UPDATE corrective_actions
            SET status = %s,
                action_taken = CASE WHEN %s <> '' THEN %s ELSE action_taken END,
                updated_by = %s,
                updated_at = now()
            WHERE id = %s
            RETURNING id, pandal_id
            """,
            (body.status, body.action_taken.strip(), body.action_taken.strip(), user["full_name"], action_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Corrective action not found.")
        write_audit_log(connection, user, "CORRECTIVE_ACTION_UPDATED", "corrective_action", action_id, {"status": body.status})
        connection.commit()
    await ops_events.broadcast({"type": "CORRECTIVE_ACTION_UPDATED", "severity": "info", "title": "Compliance Updated", "message": f"Corrective action marked {body.status}.", "entity_id": action_id})
    return {"id": action_id, "status": body.status}


# ============================================================
# Module 5: Public Grievance & Complaint Portal
# ============================================================

@router.post("/grievances", status_code=201)
async def submit_grievance(
    description: Annotated[str, Form(min_length=5, max_length=2000)],
    category: Annotated[str | None, Form()] = None,
    reporter_name: Annotated[str, Form(max_length=120)] = "Anonymous",
    reporter_phone: Annotated[str, Form(max_length=32)] = "",
    pandal_id: Annotated[str | None, Form()] = None,
    lat: Annotated[float | None, Form()] = None,
    lon: Annotated[float | None, Form()] = None,
    photo: UploadFile | None = File(default=None),
):
    photo_key = None
    if photo and photo.filename:
        photo_key, _, _ = await _upload_document(photo, "grievances")

    final_cat, priority, ai_note = _classify_grievance(description, category)
    year = datetime.now(timezone.utc).year
    gid = str(uuid.uuid4())
    with _db() as connection:
        seq_row = connection.execute(
            """
            INSERT INTO grievance_counters (year, next_value) VALUES (%s, 2)
            ON CONFLICT (year) DO UPDATE SET next_value = grievance_counters.next_value + 1
            RETURNING next_value - 1
            """,
            (year,),
        ).fetchone()
        tracking_code = f"GRV-{year}-{int(seq_row[0]):04d}"
        station_code = _nearest_station_code(connection, lat, lon)
        valid_pandal = None
        if pandal_id:
            p = connection.execute("SELECT id FROM pandals WHERE id = %s", (pandal_id,)).fetchone()
            valid_pandal = p[0] if p else None

        connection.execute(
            """
            INSERT INTO grievances (
                id, tracking_code, category, auto_priority, ai_classification_note,
                station_code, pandal_id, description, reporter_name, reporter_phone,
                lat, lon, geom, photo_object_key, status
            )
            VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s,
                %s, %s,
                CASE WHEN %s::double precision IS NOT NULL AND %s::double precision IS NOT NULL
                     THEN ST_SetSRID(ST_MakePoint(%s, %s), 4326) ELSE NULL END,
                %s, 'submitted'
            )
            """,
            (
                gid,
                tracking_code,
                final_cat,
                priority,
                ai_note,
                station_code,
                valid_pandal,
                description.strip(),
                reporter_name.strip() or "Anonymous",
                reporter_phone.strip(),
                lat,
                lon,
                lon,
                lat,
                lon,
                lat,
                photo_key,
            ),
        )
        alert = _create_alert(
            connection,
            "GRIEVANCE_SUBMITTED",
            "critical" if priority == "critical" else ("warning" if priority == "high" else "info"),
            f"New Public Grievance ({tracking_code})",
            f"{final_cat.title()} complaint routed to {station_code or 'Control Room'} [{priority.upper()}].",
            "grievance",
            gid,
        )
        connection.commit()

    await ops_events.broadcast(alert)
    return {
        "id": gid,
        "tracking_code": tracking_code,
        "category": final_cat,
        "auto_priority": priority,
        "ai_classification_note": ai_note,
        "station_code": station_code,
        "status": "submitted",
    }


@router.get("/grievances/track/{tracking_code}")
def track_grievance(tracking_code: str):
    with _db() as connection:
        row = connection.execute(
            """
            SELECT tracking_code, category, auto_priority, station_code, status, action_taken, created_at, updated_at
            FROM grievances WHERE UPPER(tracking_code) = %s
            """,
            (tracking_code.strip().upper(),),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="No grievance found with that tracking code.")
    return {
        "tracking_code": row[0],
        "category": row[1],
        "priority": row[2],
        "station_code": row[3],
        "status": row[4],
        "action_taken": row[5],
        "created_at": row[6].isoformat(),
        "updated_at": row[7].isoformat(),
    }


@router.get("/grievances")
def list_grievances(
    status: str | None = Query(default=None),
    user: dict = Depends(require_user),
):
    require_roles(user, ("admin", "officer"))
    clauses = ["TRUE"]
    params: list = []
    if status:
        clauses.append("g.status = %s")
        params.append(status)
    with _db() as connection:
        rows = connection.execute(
            f"""
            SELECT g.id, g.tracking_code, g.category, g.auto_priority, g.ai_classification_note,
                   g.station_code, g.pandal_id, p.official_number, g.description,
                   g.reporter_name, g.reporter_phone, g.lat, g.lon, g.status,
                   g.assigned_officer, g.action_taken, g.created_at, g.updated_at,
                   g.photo_object_key IS NOT NULL
            FROM grievances g
            LEFT JOIN pandals p ON p.id = g.pandal_id
            WHERE {' AND '.join(clauses)}
            ORDER BY CASE g.auto_priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                     g.created_at DESC
            LIMIT 300
            """,
            params,
        ).fetchall()
    return {
        "grievances": [
            {
                "id": r[0],
                "tracking_code": r[1],
                "category": r[2],
                "auto_priority": r[3],
                "ai_classification_note": r[4],
                "station_code": r[5],
                "pandal_id": r[6],
                "official_number": r[7],
                "description": r[8],
                "reporter_name": r[9],
                "reporter_phone": r[10],
                "lat": r[11],
                "lon": r[12],
                "status": r[13],
                "assigned_officer": r[14],
                "action_taken": r[15],
                "created_at": r[16].isoformat(),
                "updated_at": r[17].isoformat(),
                "has_photo": r[18],
            }
            for r in rows
        ]
    }


class GrievanceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["submitted", "acknowledged", "in_progress", "resolved", "closed"]
    assigned_officer: str = Field(default="", max_length=120)
    action_taken: str = Field(default="", max_length=1000)


@router.patch("/grievances/{grievance_id}")
async def update_grievance(grievance_id: str, body: GrievanceUpdate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            """
            UPDATE grievances
            SET status = %s,
                assigned_officer = CASE WHEN %s <> '' THEN %s ELSE assigned_officer END,
                action_taken = CASE WHEN %s <> '' THEN %s ELSE action_taken END,
                updated_at = now()
            WHERE id = %s
            RETURNING tracking_code
            """,
            (
                body.status,
                body.assigned_officer.strip(),
                body.assigned_officer.strip() or user["full_name"],
                body.action_taken.strip(),
                body.action_taken.strip(),
                grievance_id,
            ),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Grievance not found.")
        write_audit_log(
            connection,
            user,
            "GRIEVANCE_UPDATED",
            "grievance",
            grievance_id,
            {"tracking_code": row[0], "status": body.status},
        )
        connection.commit()
    await ops_events.broadcast({"type": "GRIEVANCE_UPDATED", "severity": "info", "title": f"Grievance {row[0]}", "message": f"Status updated to {body.status.replace('_', ' ')}.", "entity_id": grievance_id})
    return {"id": grievance_id, "tracking_code": row[0], "status": body.status}


# ============================================================
# Module 6: Alerts & Notifications
# ============================================================

@router.get("/alerts")
def list_alerts(limit: int = Query(default=100, ge=1, le=500)):
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, alert_type, severity, title, message, entity_type, entity_id,
                   acknowledged, acknowledged_by, created_at
            FROM alerts ORDER BY created_at DESC LIMIT %s
            """,
            (limit,),
        ).fetchall()
    return {
        "alerts": [
            {
                "id": r[0],
                "alert_type": r[1],
                "severity": r[2],
                "title": r[3],
                "message": r[4],
                "entity_type": r[5],
                "entity_id": r[6],
                "acknowledged": r[7],
                "acknowledged_by": r[8],
                "created_at": r[9].isoformat(),
            }
            for r in rows
        ]
    }


class AlertCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=2, max_length=160)
    message: str = Field(min_length=2, max_length=1000)
    severity: Literal["info", "warning", "critical"] = "info"


@router.post("/alerts", status_code=201)
async def broadcast_operational_alert(body: AlertCreate, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        alert = _create_alert(connection, "OFFICER_BROADCAST", body.severity, body.title.strip(), body.message.strip())
        write_audit_log(connection, user, "ALERT_BROADCAST", "alert", alert["id"], {"severity": body.severity, "title": body.title.strip()})
        connection.commit()
    await ops_events.broadcast(alert)
    return alert


@router.patch("/alerts/{alert_id}/acknowledge")
async def acknowledge_alert(alert_id: str, user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        row = connection.execute(
            "UPDATE alerts SET acknowledged = TRUE, acknowledged_by = %s WHERE id = %s RETURNING id",
            (user["full_name"], alert_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Alert not found.")
        connection.commit()
    await ops_events.broadcast({"type": "ALERT_ACK", "severity": "info", "title": "Alert Acknowledged", "message": f"Acknowledged by {user['full_name']}.", "entity_id": alert_id})
    return {"id": alert_id, "acknowledged": True}


# ============================================================
# Module 7: Analytics, Historical Records & CSV Reports
# ============================================================

@router.get("/analytics/summary")
def analytics_summary():
    with _db() as connection:
        total_pandals = connection.execute("SELECT COUNT(*) FROM pandals WHERE is_simulation IS FALSE").fetchone()[0]
        status_rows = connection.execute(
            "SELECT status, COUNT(*) FROM applications GROUP BY status"
        ).fetchall()
        cat_rows = connection.execute(
            "SELECT category, COUNT(*) FROM pandals WHERE is_simulation IS FALSE GROUP BY category ORDER BY category"
        ).fetchall()
        wave_rows = connection.execute(
            "SELECT immersion_day_wave, COUNT(*) FROM pandals WHERE is_simulation IS FALSE GROUP BY immersion_day_wave ORDER BY immersion_day_wave"
        ).fetchall()
        station_rows = connection.execute(
            """
            SELECT s.code, s.name,
                   COUNT(DISTINCT p.id) AS pandal_count,
                   COUNT(DISTINCT p.id) FILTER (WHERE a.status = 'approved') AS approved_count,
                   COUNT(DISTINCT g.id) AS grievance_count,
                   COUNT(DISTINCT g.id) FILTER (WHERE g.status IN ('resolved', 'closed')) AS resolved_count
            FROM police_stations s
            LEFT JOIN pandals p ON p.station_code = s.code AND p.is_simulation IS FALSE
            LEFT JOIN applications a ON a.pandal_id = p.id
            LEFT JOIN grievances g ON g.station_code = s.code
            GROUP BY s.code, s.name
            ORDER BY s.code
            """
        ).fetchall()
        inspected_count = connection.execute(
            "SELECT COUNT(DISTINCT pandal_id) FROM safety_inspections"
        ).fetchone()[0]
        passed_insp = connection.execute(
            """
            SELECT COUNT(*) FROM (
                SELECT DISTINCT ON (pandal_id) overall_status
                FROM safety_inspections ORDER BY pandal_id, inspected_at DESC
            ) t WHERE overall_status = 'pass'
            """
        ).fetchone()[0]
        open_ca = connection.execute(
            "SELECT COUNT(*) FROM corrective_actions WHERE status IN ('open', 'submitted')"
        ).fetchone()[0]
        grv_total = connection.execute("SELECT COUNT(*) FROM grievances").fetchone()[0]
        grv_resolved = connection.execute("SELECT COUNT(*) FROM grievances WHERE status IN ('resolved', 'closed')").fetchone()[0]
        proc_total = connection.execute("SELECT COUNT(*) FROM processions").fetchone()[0]
        proc_approved = connection.execute("SELECT COUNT(*) FROM processions WHERE approval_status = 'approved'").fetchone()[0]
        open_incidents = connection.execute("SELECT COUNT(*) FROM incidents WHERE status <> 'closed' AND is_simulation IS FALSE").fetchone()[0]
        verified_pandals = connection.execute("SELECT COUNT(*) FROM pandals WHERE is_simulation IS FALSE AND verification_status = 'verified'").fetchone()[0]
        unacked_alerts = connection.execute("SELECT COUNT(*) FROM alerts WHERE acknowledged IS FALSE").fetchone()[0]
        hist_rows = connection.execute(
            """
            SELECT festival_year, SUM(total_pandals), SUM(total_approved), SUM(total_rejected), SUM(total_incidents), SUM(total_grievances)
            FROM historical_records GROUP BY festival_year ORDER BY festival_year
            """
        ).fetchall()

    app_statuses = {r[0]: r[1] for r in status_rows}
    return {
        "kpis": {
            "total_pandals": total_pandals,
            "pending_applications": app_statuses.get("pending", 0),
            "approved_applications": app_statuses.get("approved", 0),
            "rejected_applications": app_statuses.get("rejected", 0),
            "modification_requested": app_statuses.get("modification_requested", 0),
            "verified_locations": verified_pandals,
            "inspected_pandals": inspected_count,
            "pending_inspections": max(0, total_pandals - inspected_count),
            "compliance_rate_pct": round((passed_insp / inspected_count) * 100, 1) if inspected_count else 0.0,
            "open_corrective_actions": open_ca,
            "total_grievances": grv_total,
            "resolved_grievances": grv_resolved,
            "total_processions": proc_total,
            "approved_processions": proc_approved,
            "open_incidents": open_incidents,
            "unacknowledged_alerts": unacked_alerts,
        },
        "by_category": {r[0]: r[1] for r in cat_rows},
        "by_wave": [{"wave": r[0], "count": r[1]} for r in wave_rows],
        "by_station": [
            {
                "code": r[0],
                "name": r[1],
                "pandals": r[2],
                "approved": r[3],
                "grievances": r[4],
                "resolved_grievances": r[5],
            }
            for r in station_rows
        ],
        "historical_years": [
            {
                "year": r[0],
                "total_pandals": int(r[1]),
                "total_approved": int(r[2]),
                "total_rejected": int(r[3]),
                "total_incidents": int(r[4]),
                "total_grievances": int(r[5]),
            }
            for r in hist_rows
        ],
    }


@router.get("/reports/export")
def export_report_csv(
    report_type: Literal["pandals", "grievances", "inspections", "stations"] = Query(default="pandals"),
    user: dict = Depends(require_user),
):
    require_roles(user, ("admin", "officer"))
    buffer = io.StringIO()
    writer = csv.writer(buffer)

    with _db() as connection:
        if report_type == "pandals":
            writer.writerow(["Official Number", "Name", "Station", "Category", "Crowd", "Land Type", "Status", "Verification", "Immersion Wave"])
            for r in connection.execute(
                """
                SELECT p.official_number, p.name, p.station_code, p.category, p.expected_crowd,
                       p.land_type, a.status, p.verification_status, p.immersion_day_wave
                FROM pandals p LEFT JOIN applications a ON a.pandal_id = p.id
                WHERE p.is_simulation IS FALSE ORDER BY p.official_number
                """
            ).fetchall():
                writer.writerow([_csv_cell(x) for x in r])
        elif report_type == "grievances":
            writer.writerow(["Tracking Code", "Category", "Priority", "Station", "Status", "Assigned Officer", "Action Taken", "Created At"])
            for r in connection.execute(
                """
                SELECT tracking_code, category, auto_priority, station_code, status, assigned_officer, action_taken, created_at
                FROM grievances ORDER BY created_at DESC
                """
            ).fetchall():
                writer.writerow([_csv_cell(x) for x in r])
        elif report_type == "inspections":
            writer.writerow(["Official Number", "Pandal", "Inspector", "Electrical", "Fire", "Structural", "Crowd", "Overall", "Inspected At"])
            for r in connection.execute(
                """
                SELECT p.official_number, p.name, i.inspector_name, i.electrical_status, i.fire_status,
                       i.structural_status, i.crowd_status, i.overall_status, i.inspected_at
                FROM safety_inspections i JOIN pandals p ON p.id = i.pandal_id
                ORDER BY i.inspected_at DESC
                """
            ).fetchall():
                writer.writerow([_csv_cell(x) for x in r])
        else:
            writer.writerow(["Station Code", "Station Name", "Total Pandals", "Approved", "Grievances", "Resolved Grievances"])
            for r in connection.execute(
                """
                SELECT s.code, s.name,
                       COUNT(DISTINCT p.id),
                       COUNT(DISTINCT p.id) FILTER (WHERE a.status = 'approved'),
                       COUNT(DISTINCT g.id),
                       COUNT(DISTINCT g.id) FILTER (WHERE g.status IN ('resolved', 'closed'))
                FROM police_stations s
                LEFT JOIN pandals p ON p.station_code = s.code AND p.is_simulation IS FALSE
                LEFT JOIN applications a ON a.pandal_id = p.id
                LEFT JOIN grievances g ON g.station_code = s.code
                GROUP BY s.code, s.name ORDER BY s.code
                """
            ).fetchall():
                writer.writerow([_csv_cell(x) for x in r])

    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="shivamogga-{report_type}-report.csv"'},
    )


# ============================================================
# Administration: Users, Stations, Settings, Audit Logs & Demo Seed
# ============================================================

class AdminUserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=5, max_length=160)
    full_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(default="", max_length=32)
    role: Literal["admin", "officer", "organiser"]
    station_code: str | None = Field(default=None, pattern=r"^[A-Z0-9]{2,8}$")
    committee_name: str = Field(default="", max_length=160)
    password: str = Field(min_length=8, max_length=128)


class AdminUserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["admin", "officer", "organiser"] | None = None
    is_active: bool | None = None
    station_code: str | None = None


@router.get("/admin/users")
def admin_list_users(user: dict = Depends(require_user)):
    require_roles(user, ("admin",))
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, email, full_name, phone, role, station_code, committee_name, is_active, created_at
            FROM users ORDER BY created_at DESC
            """
        ).fetchall()
    return {
        "users": [
            {
                "id": r[0],
                "email": r[1],
                "full_name": r[2],
                "phone": r[3],
                "role": r[4],
                "station_code": r[5],
                "committee_name": r[6],
                "is_active": r[7],
                "created_at": r[8].isoformat(),
            }
            for r in rows
        ]
    }


@router.post("/admin/users", status_code=201)
def admin_create_user(body: AdminUserCreate, user: dict = Depends(require_user)):
    require_roles(user, ("admin",))
    uid = f"usr-{uuid.uuid4()}"
    email = body.email.strip().lower()
    with _db() as connection:
        if connection.execute("SELECT 1 FROM users WHERE email = %s", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="Email already registered.")
        connection.execute(
            """
            INSERT INTO users (id, email, full_name, phone, password_hash, role, station_code, committee_name)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (uid, email, body.full_name.strip(), body.phone.strip(), hash_password(body.password), body.role, body.station_code, body.committee_name.strip()),
        )
        write_audit_log(connection, user, "ADMIN_USER_CREATED", "user", uid, {"email": email, "role": body.role})
        connection.commit()
    return {"id": uid, "email": email, "role": body.role}


@router.patch("/admin/users/{user_id}")
def admin_update_user(user_id: str, body: AdminUserUpdate, user: dict = Depends(require_user)):
    require_roles(user, ("admin",))
    with _db() as connection:
        row = connection.execute(
            """
            UPDATE users
            SET role = COALESCE(%s, role),
                is_active = COALESCE(%s, is_active),
                station_code = COALESCE(%s, station_code)
            WHERE id = %s RETURNING id, role, is_active
            """,
            (body.role, body.is_active, body.station_code, user_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="User not found.")
        write_audit_log(connection, user, "ADMIN_USER_UPDATED", "user", user_id, {"role": row[1], "is_active": row[2]})
        connection.commit()
    return {"id": row[0], "role": row[1], "is_active": row[2]}


class StationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(pattern=r"^[A-Z0-9]{2,8}$")
    name: str = Field(min_length=2, max_length=160)
    division: str = Field(default="Shivamogga City", max_length=120)
    contact_number: str = Field(default="", max_length=32)
    lat: float = Field(ge=13.5, le=14.5)
    lon: float = Field(ge=74.8, le=76.2)


@router.post("/admin/stations", status_code=201)
def admin_create_station(body: StationCreate, user: dict = Depends(require_user)):
    require_roles(user, ("admin",))
    with _db() as connection:
        connection.execute(
            """
            INSERT INTO police_stations (code, name, division, contact_number, lat, lon)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (code) DO UPDATE SET
                name = EXCLUDED.name, division = EXCLUDED.division,
                contact_number = EXCLUDED.contact_number, lat = EXCLUDED.lat, lon = EXCLUDED.lon
            """,
            (body.code, body.name.strip(), body.division.strip(), body.contact_number.strip(), body.lat, body.lon),
        )
        write_audit_log(connection, user, "STATION_SAVED", "police_station", body.code, {"name": body.name})
        connection.commit()
    return {"code": body.code, "name": body.name.strip()}


@router.get("/admin/audit-logs")
def admin_audit_logs(limit: int = Query(default=100, ge=1, le=500), user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, actor_email, actor_role, action, entity_type, entity_id, details, created_at
            FROM audit_logs ORDER BY created_at DESC LIMIT %s
            """,
            (limit,),
        ).fetchall()
    return {
        "logs": [
            {
                "id": r[0],
                "actor_email": r[1],
                "actor_role": r[2],
                "action": r[3],
                "entity_type": r[4],
                "entity_id": r[5],
                "details": r[6] or {},
                "created_at": r[7].isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/admin/settings")
def admin_get_settings(user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        rows = connection.execute("SELECT key, value, updated_by, updated_at FROM platform_settings ORDER BY key").fetchall()
    return {
        "settings": [
            {"key": r[0], "value": r[1], "updated_by": r[2], "updated_at": r[3].isoformat()}
            for r in rows
        ]
    }


class SettingUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str = Field(min_length=2, max_length=80)
    value: dict


@router.patch("/admin/settings")
def admin_update_setting(body: SettingUpdate, user: dict = Depends(require_user)):
    require_roles(user, ("admin",))
    with _db() as connection:
        connection.execute(
            """
            INSERT INTO platform_settings (key, value, updated_by, updated_at)
            VALUES (%s, %s, %s, now())
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
            """,
            (body.key, Jsonb(body.value), user["full_name"]),
        )
        write_audit_log(connection, user, "SETTING_UPDATED", "setting", body.key, body.value)
        connection.commit()
    return {"key": body.key, "value": body.value}


@router.post("/admin/seed-demo")
def admin_seed_demo(user: dict = Depends(require_user)):
    require_roles(user, ("admin",))
    with _db() as connection:
        result = seed_demo_data(connection)
        write_audit_log(connection, user, "DEMO_DATA_SEEDED", "system", "shivamogga-demo", result)
        connection.commit()
    return result


@router.get("/officers")
def list_officers(user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT id, full_name, role, station_code, email
            FROM users WHERE role IN ('admin', 'officer') AND is_active IS TRUE
            ORDER BY role, full_name
            """
        ).fetchall()
    return {
        "officers": [
            {"id": r[0], "full_name": r[1], "role": r[2], "station_code": r[3], "email": r[4]}
            for r in rows
        ]
    }


@router.post("/inspections/check-pending")
async def check_pending_inspections(user: dict = Depends(require_user)):
    require_roles(user, ("admin", "officer"))
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT p.id, p.official_number, p.name, p.station_code
            FROM pandals p
            WHERE p.is_simulation IS FALSE
              AND NOT EXISTS (SELECT 1 FROM safety_inspections s WHERE s.pandal_id = p.id)
            ORDER BY p.official_number
            """
        ).fetchall()
        alert = None
        if rows:
            sample = ", ".join(r[1] for r in rows[:4]) + ("..." if len(rows) > 4 else "")
            alert = _create_alert(
                connection,
                "PENDING_INSPECTIONS_REMINDER",
                "warning",
                f"{len(rows)} Pandal(s) Pending Safety Inspection",
                f"Uninspected pandals require field checklist review: {sample}.",
                "inspection",
                "",
            )
            write_audit_log(connection, user, "PENDING_INSPECTIONS_CHECKED", "inspection", "", {"pending_count": len(rows)})
            connection.commit()
    if alert:
        await ops_events.broadcast(alert)
    return {
        "pending_count": len(rows),
        "pending": [{"id": r[0], "official_number": r[1], "name": r[2], "station_code": r[3]} for r in rows],
    }


class ArchiveYearRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    festival_year: int = Field(default=2026, ge=2020, le=2050)
    notes: str = Field(default="Archived from live festival operations.", max_length=400)


@router.post("/admin/archive-year")
def archive_festival_year(body: ArchiveYearRequest, user: dict = Depends(require_user)):
    require_roles(user, ("admin",))
    with _db() as connection:
        rows = connection.execute(
            """
            SELECT s.code,
                   COUNT(DISTINCT p.id) AS total_pandals,
                   COUNT(DISTINCT p.id) FILTER (WHERE a.status = 'approved') AS total_approved,
                   COUNT(DISTINCT p.id) FILTER (WHERE a.status = 'rejected') AS total_rejected,
                   COUNT(DISTINCT i.id) AS total_incidents,
                   COUNT(DISTINCT g.id) AS total_grievances
            FROM police_stations s
            LEFT JOIN pandals p ON p.station_code = s.code AND p.is_simulation IS FALSE
            LEFT JOIN applications a ON a.pandal_id = p.id
            LEFT JOIN incidents i ON i.pandal_id = p.id AND i.is_simulation IS FALSE
            LEFT JOIN grievances g ON g.station_code = s.code
            GROUP BY s.code
            """
        ).fetchall()
        for r in rows:
            connection.execute(
                """
                INSERT INTO historical_records (
                    id, festival_year, station_code, total_pandals, total_approved,
                    total_rejected, total_incidents, total_grievances, notes
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (festival_year, station_code) DO UPDATE SET
                    total_pandals = EXCLUDED.total_pandals,
                    total_approved = EXCLUDED.total_approved,
                    total_rejected = EXCLUDED.total_rejected,
                    total_incidents = EXCLUDED.total_incidents,
                    total_grievances = EXCLUDED.total_grievances,
                    notes = EXCLUDED.notes
                """,
                (f"hist-{body.festival_year}-{r[0]}", body.festival_year, r[0], r[1], r[2], r[3], r[4], r[5], body.notes.strip()),
            )
        write_audit_log(connection, user, "FESTIVAL_YEAR_ARCHIVED", "historical_records", str(body.festival_year), {"stations": len(rows)})
        connection.commit()
    return {"archived_year": body.festival_year, "stations_archived": len(rows)}
