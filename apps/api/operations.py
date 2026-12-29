import asyncio
import base64
import hmac
import json
import logging
import os
import uuid
from contextlib import contextmanager
from datetime import date, datetime, time, timezone
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

import boto3
import psycopg
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, model_validator
from psycopg.types.json import Jsonb

from auth import require_roles, require_user
from geo_safety import check_sensitive_zones
from gis import Coordinate

logger = logging.getLogger(__name__)


def _require_staff(user: dict = Depends(require_user)) -> dict:
    return require_roles(user, ("admin", "officer"))


router = APIRouter(
    prefix="/api/operations",
    tags=["field operations"],
    dependencies=[Depends(_require_staff)],
)
emergency_router = APIRouter(prefix="/api", tags=["field operations"])
procession_router = APIRouter(
    prefix="/api/processions",
    tags=["processions"],
    dependencies=[Depends(_require_staff)],
)

LOCAL_TIMEZONE = ZoneInfo("Asia/Kolkata")
DEPARTMENTS = ("police", "electricity_mescom", "fire", "municipal")
DEPARTMENT_LABELS = {
    "police": "Police",
    "electricity_mescom": "MESCOM",
    "fire": "Fire",
    "municipal": "Municipal",
}
MAX_PHOTO_BYTES = 5 * 1024 * 1024
ALLOWED_PHOTO_TYPES = {
    "image/jpeg": (".jpg", b"\xff\xd8\xff"),
    "image/png": (".png", b"\x89PNG\r\n\x1a\n"),
    "image/webp": (".webp", b"RIFF"),
}
SENSITIVE_ZONE_ALERT = "ENTERING SENSITIVE RELIGIOUS ZONE — DJ/SOUND MUST BE OFF"


class EventConnections:
    def __init__(self):
        self.connections: set[WebSocket] = set()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.connections.add(websocket)

    def disconnect(self, websocket: WebSocket):
        self.connections.discard(websocket)

    async def broadcast(self, event: dict):
        stale = []
        for websocket in self.connections:
            try:
                await websocket.send_json(event)
            except (RuntimeError, WebSocketDisconnect):
                stale.append(websocket)
        for websocket in stale:
            self.disconnect(websocket)


events = EventConnections()


@contextmanager
def _db_connection():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise HTTPException(status_code=503, detail="The PostGIS operations database is not configured.")
    try:
        with psycopg.connect(database_url, connect_timeout=3) as connection:
            yield connection
    except psycopg.Error as error:
        logger.error("PostGIS field operations request failed", exc_info=True)
        raise HTTPException(
            status_code=503,
            detail="The PostGIS field operations service is unavailable.",
        ) from error


def _category_suggestion(
    expected_crowd: int,
    past_incidents_count: int,
    nearest_sensitive_site_m: float | None,
) -> tuple[str, list[str]]:
    reasons = []
    if expected_crowd >= 10000:
        reasons.append("expected_crowd_at_least_10000")
    if past_incidents_count >= 3:
        reasons.append("three_or_more_past_incidents")
    if nearest_sensitive_site_m is not None and nearest_sensitive_site_m <= 100:
        reasons.append("within_100m_of_sensitive_religious_site")
    if reasons:
        return "A", reasons

    if expected_crowd >= 2500:
        reasons.append("expected_crowd_at_least_2500")
    if past_incidents_count >= 1:
        reasons.append("past_incident_recorded")
    if nearest_sensitive_site_m is not None and nearest_sensitive_site_m <= 300:
        reasons.append("within_300m_of_sensitive_religious_site")
    return ("B", reasons) if reasons else ("C", ["no_configured_elevated_risk_factors"])


def _nearest_sensitive_site_distance(connection, lon: float, lat: float) -> float | None:
    row = connection.execute(
        """
        SELECT ROUND(MIN(ST_Distance(
            feature.geom::geography,
            ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
        ))::numeric, 1)
        FROM gis_features AS feature
        WHERE feature.is_simulation IS FALSE
          AND feature.source IN ('openstreetmap', 'kgis_verified')
          AND feature.category IN ('mosque', 'religious_site')
        """,
        (lon, lat),
    ).fetchone()
    return float(row[0]) if row and row[0] is not None else None


def _suggestion_for_point(connection, coordinate: Coordinate, crowd: int, incidents: int):
    distance = _nearest_sensitive_site_distance(
        connection, coordinate.lon, coordinate.lat
    )
    category, reasons = _category_suggestion(crowd, incidents, distance)
    return {
        "category": category,
        "reasons": reasons,
        "nearest_sensitive_site_m": distance,
        "thresholds": {
            "category_a_crowd": 10000,
            "category_a_past_incidents": 3,
            "category_a_sensitive_site_m": 100,
            "category_b_crowd": 2500,
            "category_b_past_incidents": 1,
            "category_b_sensitive_site_m": 300,
        },
    }


def _allocate_official_number(connection, station_code: str) -> str:
    row = connection.execute(
        """
        INSERT INTO pandal_number_counters (station_code, next_value)
        VALUES (%s, 2)
        ON CONFLICT (station_code) DO UPDATE
            SET next_value = pandal_number_counters.next_value + 1
        RETURNING next_value - 1
        """,
        (station_code,),
    ).fetchone()
    return f"SMG-{station_code}-{int(row[0]):04d}"


class CategorySuggestionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    location: Coordinate
    expected_crowd: int = Field(ge=0, le=500000)
    past_incidents_count: int = Field(ge=0, le=10000)


class PandalRegistrationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=160)
    committee_name: str = Field(default="", max_length=160)
    station_code: str = Field(pattern=r"^[A-Z0-9]{2,8}$")
    location: Coordinate
    category: Literal["A", "B", "C"]
    category_confirmed: bool
    category_override_note: str = Field(default="", max_length=500)
    expected_crowd: int = Field(ge=0, le=500000)
    past_incidents_count: int = Field(default=0, ge=0, le=10000)
    past_fights_notes: str = Field(default="", max_length=3000)
    historical_troops_needed: int = Field(default=0, ge=0, le=10000)
    land_type: Literal["Government", "Public_Road", "Private"]
    is_disputed: bool = False
    landowner_noc_uploaded: bool = False
    installation_date: date
    immersion_day_wave: Literal[
        "day_1", "day_3", "day_5", "day_7", "day_11", "day_21", "day_40_50_custom"
    ]
    custom_wave_label: str = Field(default="", max_length=80)
    immersion_date: date
    has_dj: bool = False
    registration_type: Literal["registered", "surveyed"] = "registered"

    @model_validator(mode="after")
    def validate_registration(self):
        if self.immersion_date < self.installation_date:
            raise ValueError("Immersion date cannot be before installation date.")
        if self.immersion_day_wave == "day_40_50_custom" and not self.custom_wave_label.strip():
            raise ValueError("Enter the custom immersion wave label.")
        return self


class ClearanceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["pending", "approved", "rejected"]
    remarks: str = Field(default="", max_length=1000)


class ForceRegistrationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    unit_name: str = Field(min_length=1, max_length=120)
    type: Literal["KSRP", "DAR", "Civil"]
    location: Coordinate


class RouteGeometry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["LineString"]
    coordinates: list[tuple[float, float]] = Field(min_length=2, max_length=10000)

    @model_validator(mode="after")
    def coordinates_are_valid(self):
        for lon, lat in self.coordinates:
            if not (-180 <= lon <= 180 and -90 <= lat <= 90):
                raise ValueError("Route coordinates must be valid longitude/latitude pairs.")
        return self


class ProcessionRegistrationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pandal_id: str = Field(min_length=1, max_length=64)
    route_geom: RouteGeometry
    has_dj: bool | None = None


class SOSRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    official_number: str = Field(min_length=1, max_length=40)
    location: Coordinate
    description: str = Field(default="SOS emergency alert", max_length=1000)


class NoiseMonitorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    simulate_past_10pm: bool = False


def _photo_storage_client():
    required = ("MINIO_ENDPOINT", "MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD")
    if any(not os.environ.get(name) for name in required):
        raise HTTPException(status_code=503, detail="Photo storage is not configured.")
    return boto3.client(
        "s3",
        endpoint_url=os.environ["MINIO_ENDPOINT"],
        aws_access_key_id=os.environ["MINIO_ROOT_USER"],
        aws_secret_access_key=os.environ["MINIO_ROOT_PASSWORD"],
        region_name="us-east-1",
        config=Config(
            connect_timeout=3,
            read_timeout=10,
            retries={"max_attempts": 1},
        ),
    )


async def _store_photo(photo: UploadFile) -> tuple[str, str]:
    extension_and_signature = ALLOWED_PHOTO_TYPES.get(photo.content_type or "")
    if extension_and_signature is None:
        raise HTTPException(status_code=415, detail="Upload a JPEG, PNG, or WebP field photo.")
    extension, signature = extension_and_signature
    content = await photo.read(MAX_PHOTO_BYTES + 1)
    if not content or len(content) > MAX_PHOTO_BYTES:
        raise HTTPException(status_code=413, detail="Field photos must be between 1 byte and 5 MiB.")
    is_valid_signature = (
        content.startswith(signature)
        if photo.content_type != "image/webp"
        else content.startswith(b"RIFF") and content[8:12] == b"WEBP"
    )
    if not is_valid_signature:
        raise HTTPException(status_code=415, detail="The uploaded file does not match its image type.")

    client = _photo_storage_client()
    bucket = os.environ.get("MINIO_BUCKET", "festival-media")
    try:
        try:
            client.head_bucket(Bucket=bucket)
        except ClientError as error:
            code = str(error.response.get("Error", {}).get("Code", ""))
            if code not in {"404", "NoSuchBucket", "NotFound"}:
                raise
            client.create_bucket(Bucket=bucket)
        object_key = f"field-spots/{uuid.uuid4()}{extension}"
        client.put_object(
            Bucket=bucket,
            Key=object_key,
            Body=content,
            ContentType=photo.content_type,
        )
    except (BotoCoreError, ClientError) as error:
        logger.error("Unable to store a field photo in MinIO", exc_info=True)
        raise HTTPException(status_code=503, detail="Field photo storage is unavailable.") from error
    return object_key, bucket


def _remove_photo(object_key: str, bucket: str) -> None:
    try:
        _photo_storage_client().delete_object(Bucket=bucket, Key=object_key)
    except (BotoCoreError, ClientError):
        logger.error("Unable to remove an orphaned field photo from MinIO", exc_info=True)


def _geo_feature(feature_id, geometry_json, properties):
    if not geometry_json:
        return None
    return {
        "type": "Feature",
        "id": feature_id,
        "geometry": json.loads(geometry_json),
        "properties": properties,
    }


@router.post("/pandals/classify")
def suggest_pandal_category(request: CategorySuggestionRequest):
    with _db_connection() as connection:
        suggestion = _suggestion_for_point(
            connection,
            request.location,
            request.expected_crowd,
            request.past_incidents_count,
        )
    return {
        "suggested_category": suggestion["category"],
        "reasons": suggestion["reasons"],
        "nearest_sensitive_site_m": suggestion["nearest_sensitive_site_m"],
        "thresholds": suggestion["thresholds"],
        "requires_officer_confirmation": True,
    }


@router.post("/pandals", status_code=201)
def register_pandal(request: PandalRegistrationRequest):
    if not request.category_confirmed:
        raise HTTPException(
            status_code=400,
            detail="An officer must confirm the suggested or overridden sensitivity category.",
        )

    pandal_id = str(uuid.uuid4())
    application_id = str(uuid.uuid4())
    with _db_connection() as connection:
        suggestion = _suggestion_for_point(
            connection,
            request.location,
            request.expected_crowd,
            request.past_incidents_count,
        )
        if request.category != suggestion["category"] and not request.category_override_note.strip():
            raise HTTPException(
                status_code=422,
                detail="Add an officer note when overriding the suggested category.",
            )
        official_number = _allocate_official_number(connection, request.station_code)
        connection.execute(
            """
            INSERT INTO pandals (
                id, official_number, station_code, name, committee_name,
                category, category_suggested, category_confirmed,
                category_override_note, expected_crowd,
                past_incidents_count, past_fights_notes, historical_troops_needed,
                land_type, is_disputed, landowner_noc_uploaded, installation_date,
                immersion_day_wave, custom_wave_label, immersion_date, has_dj,
                registration_type, geom, is_simulation
            )
            VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, TRUE, %s, %s,
                %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s,
                %s, %s,
                ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE
            )
            """,
            (
                pandal_id,
                official_number,
                request.station_code,
                request.name.strip(),
                request.committee_name.strip(),
                request.category,
                suggestion["category"],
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
                request.registration_type,
                request.location.lon,
                request.location.lat,
            ),
        )
        connection.execute(
            """
            INSERT INTO applications (id, pandal_id)
            VALUES (%s, %s)
            """,
            (application_id, pandal_id),
        )
        for department in DEPARTMENTS:
            connection.execute(
                """
                INSERT INTO application_clearances (application_id, department)
                VALUES (%s, %s)
                """,
                (application_id, department),
            )

    return {
        "pandal_id": pandal_id,
        "official_number": official_number,
        "application_id": application_id,
        "suggested_category": suggestion["category"],
        "confirmed_category": request.category,
        "category_reasons": suggestion["reasons"],
        "clearances": {department: "pending" for department in DEPARTMENTS},
    }


@router.get("/dashboard")
def operations_dashboard():
    with _db_connection() as connection:
        category_rows = connection.execute(
            """
            SELECT category, COUNT(*) FROM pandals
            WHERE is_simulation IS FALSE
            GROUP BY category ORDER BY category
            """
        ).fetchall()
        wave_rows = connection.execute(
            """
            SELECT immersion_day_wave, custom_wave_label, COUNT(*)
            FROM pandals
            WHERE is_simulation IS FALSE
            GROUP BY immersion_day_wave, custom_wave_label
            ORDER BY immersion_day_wave, custom_wave_label
            """
        ).fetchall()
        pending_count = connection.execute(
            "SELECT COUNT(*) FROM applications WHERE status = 'pending'"
        ).fetchone()[0]
        force_rows = connection.execute(
            "SELECT type, status, COUNT(*) FROM police_forces GROUP BY type, status"
        ).fetchall()
        incident_count = connection.execute(
            "SELECT COUNT(*) FROM incidents WHERE status <> 'closed' AND is_simulation IS FALSE"
        ).fetchone()[0]
    return {
        "pandal_categories": {row[0]: row[1] for row in category_rows},
        "immersion_waves": [
            {
                "wave": row[0],
                "custom_label": row[1],
                "count": row[2],
            }
            for row in wave_rows
        ],
        "pending_applications": pending_count,
        "forces": [
            {"type": row[0], "status": row[1], "count": row[2]}
            for row in force_rows
        ],
        "open_incidents": incident_count,
    }


@router.get("/pandals")
def list_pandals():
    with _db_connection() as connection:
        rows = connection.execute(
            """
            SELECT id, official_number, name, category, registration_type, has_dj,
                   ST_X(geom), ST_Y(geom)
            FROM pandals
            WHERE is_simulation IS FALSE
            ORDER BY official_number
            """
        ).fetchall()
    return {
        "pandals": [
            {
                "id": row[0],
                "official_number": row[1],
                "name": row[2],
                "category": row[3],
                "registration_type": row[4],
                "has_dj": row[5],
                "location": {"lon": row[6], "lat": row[7]},
            }
            for row in rows
        ]
    }


@router.get("/map-layers")
def operational_map_layers():
    with _db_connection() as connection:
        pandals = connection.execute(
            """
            SELECT id, official_number, name, category, registration_type, has_dj,
                   is_disputed, ST_AsGeoJSON(geom)
            FROM pandals
            WHERE is_simulation IS FALSE
            ORDER BY official_number
            """
        ).fetchall()
        sensitive_sites = connection.execute(
            """
            SELECT id, name, category,
                   ST_AsGeoJSON(ST_Buffer(geom::geography, 100)::geometry)
            FROM gis_features
            WHERE is_simulation IS FALSE
              AND source IN ('openstreetmap', 'kgis_verified')
              AND category IN ('mosque', 'religious_site')
            ORDER BY name
            """
        ).fetchall()
        forces = connection.execute(
            """
            SELECT id, unit_name, type, status, ST_AsGeoJSON(geom)
            FROM police_forces ORDER BY type, unit_name
            """
        ).fetchall()
        incidents = connection.execute(
            """
            SELECT id, official_number, incident_type, severity, status, description,
                   ST_AsGeoJSON(geom)
            FROM incidents
            WHERE status <> 'closed' AND is_simulation IS FALSE
            ORDER BY created_at DESC
            LIMIT 500
            """
        ).fetchall()
        processions = connection.execute(
            """
            SELECT procession.id, pandal.official_number, pandal.name,
                   procession.status, procession.has_dj,
                   ST_AsGeoJSON(procession.last_point)
            FROM processions AS procession
            JOIN pandals AS pandal ON pandal.id = procession.pandal_id
            WHERE procession.status <> 'completed'
              AND procession.last_point IS NOT NULL
            ORDER BY procession.location_updated_at DESC
            """
        ).fetchall()

    features = []
    for row in pandals:
        features.append(
            _geo_feature(
                row[0],
                row[7],
                {
                    "category": (
                        "unregistered_field_spot"
                        if row[4] == "unregistered_field_spot"
                        else "pandal"
                    ),
                    "official_number": row[1],
                    "name": row[2],
                    "sensitivity": row[3],
                    "registration_type": row[4],
                    "has_dj": row[5],
                    "is_disputed": row[6],
                },
            )
        )
    for row in sensitive_sites:
        features.append(
            _geo_feature(
                f"zone-{row[0]}",
                row[3],
                {
                    "category": "sensitive_zone_buffer",
                    "name": row[1],
                    "site_category": row[2],
                    "radius_m": 100,
                },
            )
        )
    for row in forces:
        features.append(
            _geo_feature(
                row[0],
                row[4],
                {
                    "category": "police_force",
                    "name": row[1],
                    "force_type": row[2],
                    "status": row[3],
                },
            )
        )
    for row in incidents:
        features.append(
            _geo_feature(
                row[0],
                row[6],
                {
                    "category": "incident",
                    "official_number": row[1],
                    "name": row[2],
                    "severity": row[3],
                    "status": row[4],
                    "description": row[5],
                },
            )
        )
    for row in processions:
        features.append(
            _geo_feature(
                row[0],
                row[5],
                {
                    "category": "live_procession",
                    "official_number": row[1],
                    "name": row[2],
                    "status": row[3],
                    "has_dj": row[4],
                },
            )
        )
    return {"type": "FeatureCollection", "features": features}


@router.get("/applications")
def list_applications():
    with _db_connection() as connection:
        rows = connection.execute(
            """
            SELECT application.id, application.status, application.officer_remarks,
                   pandal.id, pandal.official_number, pandal.name, pandal.category,
                   pandal.category_suggested, pandal.expected_crowd,
                   pandal.past_incidents_count, pandal.past_fights_notes,
                   pandal.historical_troops_needed, pandal.land_type,
                   pandal.is_disputed, pandal.landowner_noc_uploaded,
                   pandal.has_dj, pandal.installation_date, pandal.immersion_date,
                   pandal.immersion_day_wave, pandal.custom_wave_label,
                   pandal.category_override_note
            FROM applications AS application
            JOIN pandals AS pandal ON pandal.id = application.pandal_id
            ORDER BY application.created_at
            """
        ).fetchall()
        clearance_rows = connection.execute(
            """
            SELECT application_id, department, status, remarks
            FROM application_clearances ORDER BY department
            """
        ).fetchall()
    clearances: dict[str, dict] = {}
    for row in clearance_rows:
        clearances.setdefault(row[0], {})[row[1]] = {
            "status": row[2],
            "remarks": row[3],
        }
    return {
        "applications": [
            {
                "id": row[0],
                "status": row[1],
                "officer_remarks": row[2],
                "pandal": {
                    "id": row[3],
                    "official_number": row[4],
                    "name": row[5],
                    "category": row[6],
                    "category_suggested": row[7],
                    "expected_crowd": row[8],
                    "past_incidents_count": row[9],
                    "past_fights_notes": row[10],
                    "historical_troops_needed": row[11],
                    "land_type": row[12],
                    "is_disputed": row[13],
                    "landowner_noc_uploaded": row[14],
                    "has_dj": row[15],
                    "installation_date": row[16].isoformat(),
                    "immersion_date": row[17].isoformat(),
                    "immersion_day_wave": row[18],
                    "custom_wave_label": row[19],
                    "category_override_note": row[20],
                },
                "clearances": clearances.get(row[0], {}),
            }
            for row in rows
        ]
    }


@router.patch("/applications/{application_id}/clearances/{department}")
def update_clearance(
    application_id: str,
    department: Literal["police", "electricity_mescom", "fire", "municipal"],
    request: ClearanceUpdate,
):
    with _db_connection() as connection:
        row = connection.execute(
            """
            UPDATE application_clearances AS clearance
            SET status = %s, remarks = %s, updated_at = now()
            WHERE clearance.application_id = %s
              AND clearance.department = %s
              AND EXISTS (
                  SELECT 1 FROM applications
                  WHERE id = clearance.application_id AND status = 'pending'
              )
            RETURNING status
            """,
            (request.status, request.remarks.strip(), application_id, department),
        ).fetchone()
        if row is None:
            exists = connection.execute(
                "SELECT status FROM applications WHERE id = %s",
                (application_id,),
            ).fetchone()
            if not exists:
                raise HTTPException(status_code=404, detail="Application not found.")
            if exists[0] != "pending":
                raise HTTPException(status_code=409, detail="Clearances are locked after the application is decided.")
            raise HTTPException(status_code=404, detail="Clearance lane not found.")
    return {
        "application_id": application_id,
        "department": department,
        "status": row[0],
    }


def _certificate_secret() -> bytes:
    secret = os.environ.get("NOC_SIGNING_SECRET", "")
    if len(secret) < 32:
        raise HTTPException(
            status_code=503,
            detail="Set a 32-character NOC_SIGNING_SECRET before issuing permission QR certificates.",
        )
    return secret.encode("utf-8")


def _signed_certificate(payload: dict) -> tuple[str, str]:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    signature = hmac.new(_certificate_secret(), canonical, "sha256").digest()
    encode = lambda value: base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")
    qr_data = f"NOC1.{encode(canonical)}.{encode(signature)}"
    return qr_data, encode(signature)


@router.post("/applications/{application_id}/issue")
def issue_final_noc(application_id: str):
    title = "Consolidated Festival NOC & Permission QR"
    with _db_connection() as connection:
        application = connection.execute(
            """
            SELECT application.status, pandal.id, pandal.official_number, pandal.name,
                   pandal.category, pandal.land_type, pandal.is_disputed,
                   pandal.landowner_noc_uploaded
            FROM applications AS application
            JOIN pandals AS pandal ON pandal.id = application.pandal_id
            WHERE application.id = %s
            FOR UPDATE OF application
            """,
            (application_id,),
        ).fetchone()
        if application is None:
            raise HTTPException(status_code=404, detail="Application not found.")
        existing_certificate = connection.execute(
            """
            SELECT id, payload, signature
            FROM permission_certificates WHERE application_id = %s
            """,
            (application_id,),
        ).fetchone()
        if existing_certificate:
            payload = existing_certificate[1]
            qr_data, signature = _signed_certificate(payload)
            if not hmac.compare_digest(signature, existing_certificate[2]):
                raise HTTPException(status_code=503, detail="Stored certificate signature could not be verified.")
            return {
                "certificate_id": existing_certificate[0],
                "title": title,
                "pandal_number": payload["official_number"],
                "qr_data": qr_data,
                "payload": payload,
                "signature_algorithm": "HMAC-SHA256",
            }
        if application[6]:
            raise HTTPException(status_code=409, detail="Approval is blocked while the land status is disputed.")
        if application[5] == "Private" and not application[7]:
            raise HTTPException(status_code=409, detail="Upload the landowner NOC before approval.")
        clearance_rows = connection.execute(
            """
            SELECT department, status FROM application_clearances
            WHERE application_id = %s ORDER BY department
            """,
            (application_id,),
        ).fetchall()
        statuses = {row[0]: row[1] for row in clearance_rows}
        waiting = [department for department in DEPARTMENTS if statuses.get(department) != "approved"]
        if waiting:
            cleared = len(DEPARTMENTS) - len(waiting)
            waiting_names = ", ".join(DEPARTMENT_LABELS[item] for item in waiting)
            raise HTTPException(
                status_code=409,
                detail=f"{cleared}/4 clearances done — waiting on {waiting_names}.",
            )
        if application[0] != "pending":
            raise HTTPException(status_code=409, detail="Application is no longer pending.")

        certificate_id = str(uuid.uuid4())
        payload = {
            "certificate_id": certificate_id,
            "title": title,
            "application_id": application_id,
            "pandal_id": application[1],
            "official_number": application[2],
            "pandal_name": application[3],
            "sensitivity_category": application[4],
            "issued_at": datetime.now(timezone.utc).isoformat(),
        }
        qr_data, signature = _signed_certificate(payload)
        connection.execute(
            """
            INSERT INTO permission_certificates (id, application_id, title, payload, signature)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (certificate_id, application_id, title, Jsonb(payload), signature),
        )
        connection.execute(
            """
            UPDATE applications SET status = 'approved', updated_at = now()
            WHERE id = %s
            """,
            (application_id,),
        )
    return {
        "certificate_id": certificate_id,
        "title": title,
        "pandal_number": application[2],
        "qr_data": qr_data,
        "payload": payload,
        "signature_algorithm": "HMAC-SHA256",
    }


@router.get("/certificates/{certificate_id}")
def get_certificate(certificate_id: str):
    with _db_connection() as connection:
        row = connection.execute(
            """
            SELECT title, payload, signature
            FROM permission_certificates WHERE id = %s
            """,
            (certificate_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Permission certificate not found.")
    qr_data, signature = _signed_certificate(row[1])
    if not hmac.compare_digest(signature, row[2]):
        raise HTTPException(status_code=503, detail="Stored certificate signature could not be verified.")
    return {
        "title": row[0],
        "payload": row[1],
        "signature_algorithm": "HMAC-SHA256",
        "verified": True,
        "qr_data": qr_data,
    }


@router.post("/field-spots", status_code=201)
async def report_unregistered_pandal(
    station_code: Annotated[str, Form(pattern=r"^[A-Z0-9]{2,8}$")],
    lat: Annotated[float, Form(ge=13.88, le=13.98)],
    lon: Annotated[float, Form(ge=75.52, le=75.63)],
    photo: Annotated[UploadFile, File()],
    description: Annotated[str, Form(max_length=1000)] = "Unregistered pandal reported by field officer",
):
    object_key, bucket = await _store_photo(photo)
    pandal_id = str(uuid.uuid4())
    incident_id = str(uuid.uuid4())
    current_date = datetime.now(LOCAL_TIMEZONE).date()
    try:
        with _db_connection() as connection:
            official_number = _allocate_official_number(connection, station_code)
            connection.execute(
                """
                INSERT INTO pandals (
                    id, official_number, station_code, name, category,
                    category_suggested, category_confirmed, expected_crowd,
                    land_type, installation_date, immersion_day_wave,
                    immersion_date, registration_type, field_photo_object_key,
                    geom, is_simulation
                )
                VALUES (
                    %s, %s, %s, 'Unregistered field spot', 'C', 'C', FALSE, 0,
                    'Unknown', %s, 'day_1', %s, 'unregistered_field_spot', %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE
                )
                """,
                (
                    pandal_id,
                    official_number,
                    station_code,
                    current_date,
                    current_date,
                    object_key,
                    lon,
                    lat,
                ),
            )
            connection.execute(
                """
                INSERT INTO incidents (
                    id, pandal_id, official_number, incident_type, severity,
                    description, geom, is_simulation
                )
                VALUES (
                    %s, %s, %s, 'unregistered_pandal', 'high', %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE
                )
                """,
                (incident_id, pandal_id, official_number, description.strip(), lon, lat),
            )
    except HTTPException:
        _remove_photo(object_key, bucket)
        raise

    await events.broadcast(
        {
            "type": "UNREGISTERED_PANDAL_REPORTED",
            "incident_id": incident_id,
            "official_number": official_number,
            "latitude": lat,
            "longitude": lon,
        }
    )
    return {
        "pandal_id": pandal_id,
        "incident_id": incident_id,
        "official_number": official_number,
        "registration_type": "unregistered_field_spot",
        "photo_uploaded": True,
    }


@router.post("/forces", status_code=201)
def register_force(request: ForceRegistrationRequest):
    force_id = str(uuid.uuid4())
    with _db_connection() as connection:
        connection.execute(
            """
            INSERT INTO police_forces (id, unit_name, type, status, geom)
            VALUES (%s, %s, %s, 'standby', ST_SetSRID(ST_MakePoint(%s, %s), 4326))
            """,
            (
                force_id,
                request.unit_name.strip(),
                request.type,
                request.location.lon,
                request.location.lat,
            ),
        )
    return {"id": force_id, "unit_name": request.unit_name.strip(), "type": request.type, "status": "standby"}


@router.get("/forces")
def list_forces():
    with _db_connection() as connection:
        rows = connection.execute(
            """
            SELECT force.id, force.unit_name, force.type, force.status,
                   force.assigned_incident_id, incident.official_number,
                   ST_X(force.geom), ST_Y(force.geom)
            FROM police_forces AS force
            LEFT JOIN incidents AS incident ON incident.id = force.assigned_incident_id
            ORDER BY force.type, force.unit_name
            """
        ).fetchall()
    return {
        "forces": [
            {
                "id": row[0],
                "unit_name": row[1],
                "type": row[2],
                "status": row[3],
                "assigned_incident_id": row[4],
                "official_number": row[5],
                "location": {"lon": row[6], "lat": row[7]},
            }
            for row in rows
        ]
    }


@router.get("/processions")
def list_processions():
    with _db_connection() as connection:
        rows = connection.execute(
            """
            SELECT procession.id, pandal.id, pandal.official_number, pandal.name,
                   procession.status, procession.has_dj,
                   ST_X(procession.last_point), ST_Y(procession.last_point)
            FROM processions AS procession
            JOIN pandals AS pandal ON pandal.id = procession.pandal_id
            WHERE procession.status <> 'completed'
            ORDER BY procession.created_at DESC
            LIMIT 200
            """
        ).fetchall()
    return {
        "processions": [
            {
                "id": row[0],
                "pandal_id": row[1],
                "official_number": row[2],
                "pandal_name": row[3],
                "status": row[4],
                "has_dj": row[5],
                "location": {"lon": row[6], "lat": row[7]}
                if row[6] is not None and row[7] is not None
                else None,
            }
            for row in rows
        ]
    }


@emergency_router.get("/incidents", dependencies=[Depends(_require_staff)])
def list_incidents():
    with _db_connection() as connection:
        rows = connection.execute(
            """
            SELECT id, official_number, incident_type, severity, status, description,
                   ST_X(geom), ST_Y(geom), created_at
            FROM incidents
            WHERE status <> 'closed' AND is_simulation IS FALSE
            ORDER BY CASE severity
                WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3
            END, created_at DESC
            LIMIT 500
            """
        ).fetchall()
    return {
        "incidents": [
            {
                "id": row[0],
                "official_number": row[1],
                "incident_type": row[2],
                "severity": row[3],
                "status": row[4],
                "description": row[5],
                "location": {"lon": row[6], "lat": row[7]},
                "created_at": row[8].isoformat(),
            }
            for row in rows
        ]
    }


def _nearest_standby_force(connection, lon: float, lat: float):
    return connection.execute(
        """
        SELECT id, unit_name, type,
               ROUND(ST_Distance(
                   geom::geography,
                   ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
               )::numeric, 1)
        FROM police_forces
        WHERE status = 'standby'
        ORDER BY ST_Distance(
            geom::geography,
            ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
        )
        LIMIT 1
        """,
        (lon, lat, lon, lat),
    ).fetchone()


@emergency_router.post("/sos", status_code=201)
async def create_sos(request: SOSRequest):
    incident_id = str(uuid.uuid4())
    with _db_connection() as connection:
        pandal = connection.execute(
            "SELECT id FROM pandals WHERE official_number = %s",
            (request.official_number,),
        ).fetchone()
        if pandal is None:
            raise HTTPException(status_code=404, detail="Pandal number not found.")
        connection.execute(
            """
            INSERT INTO incidents (
                id, pandal_id, official_number, incident_type, severity,
                description, geom, is_simulation
            )
            VALUES (
                %s, %s, %s, 'sos', 'critical', %s,
                ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE
            )
            """,
            (
                incident_id,
                pandal[0],
                request.official_number,
                request.description.strip(),
                request.location.lon,
                request.location.lat,
            ),
        )
        nearest = _nearest_standby_force(
            connection, request.location.lon, request.location.lat
        )
    nearest_unit = (
        {
            "id": nearest[0],
            "unit_name": nearest[1],
            "type": nearest[2],
            "distance_m": float(nearest[3]),
        }
        if nearest
        else None
    )
    await events.broadcast(
        {
            "type": "SOS_CRITICAL",
            "incident_id": incident_id,
            "official_number": request.official_number,
            "latitude": request.location.lat,
            "longitude": request.location.lon,
            "nearest_unit": nearest_unit,
        }
    )
    return {
        "incident_id": incident_id,
        "official_number": request.official_number,
        "severity": "critical",
        "nearest_unit": nearest_unit,
        "dispatch_endpoint": f"/api/incidents/{incident_id}/dispatch",
    }


@emergency_router.post("/incidents/{incident_id}/dispatch", dependencies=[Depends(_require_staff)])
async def dispatch_nearest_force(incident_id: str):
    with _db_connection() as connection:
        incident = connection.execute(
            """
            SELECT official_number, ST_X(geom), ST_Y(geom)
            FROM incidents
            WHERE id = %s AND status <> 'closed' AND is_simulation IS FALSE
            FOR UPDATE
            """,
            (incident_id,),
        ).fetchone()
        if incident is None:
            raise HTTPException(status_code=404, detail="Open incident not found.")
        force = connection.execute(
            """
            SELECT id, unit_name, type
            FROM police_forces
            WHERE status = 'standby'
            ORDER BY ST_Distance(
                geom::geography,
                ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
            )
            LIMIT 1
            FOR UPDATE SKIP LOCKED
            """,
            (incident[1], incident[2]),
        ).fetchone()
        if force is None:
            raise HTTPException(status_code=409, detail="No standby force unit is available to dispatch.")
        connection.execute(
            """
            UPDATE police_forces
            SET status = 'deployed', assigned_incident_id = %s, updated_at = now()
            WHERE id = %s
            """,
            (incident_id, force[0]),
        )
        connection.execute(
            "UPDATE incidents SET status = 'acknowledged' WHERE id = %s",
            (incident_id,),
        )
    response = {
        "incident_id": incident_id,
        "official_number": incident[0],
        "unit": {"id": force[0], "unit_name": force[1], "type": force[2]},
        "status": "deployed",
    }
    await events.broadcast({"type": "FORCE_DISPATCHED", **response})
    return response


@router.post("/routes/check")
def check_route_zones(geometry: RouteGeometry):
    return check_sensitive_zones(geometry.model_dump())


@procession_router.post("", status_code=201)
async def create_procession(request: ProcessionRegistrationRequest):
    procession_id = str(uuid.uuid4())
    geometry = request.route_geom.model_dump()
    with _db_connection() as connection:
        pandal = connection.execute(
            "SELECT has_dj, official_number FROM pandals WHERE id = %s",
            (request.pandal_id,),
        ).fetchone()
        if pandal is None:
            raise HTTPException(status_code=404, detail="Pandal not found.")
        has_dj = pandal[0] if request.has_dj is None else request.has_dj
        connection.execute(
            """
            INSERT INTO processions (id, pandal_id, route_geom, has_dj, status)
            VALUES (
                %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), %s, 'queued'
            )
            """,
            (procession_id, request.pandal_id, json.dumps(geometry), has_dj),
        )
    zone_check = check_sensitive_zones(geometry)
    if zone_check["status"] == "alert":
        await events.broadcast(
            {
                "type": "SENSITIVE_ZONE_ROUTE_ALERT",
                "procession_id": procession_id,
                "official_number": pandal[1],
                "message": SENSITIVE_ZONE_ALERT,
                "zones": zone_check["zones"],
            }
        )
    return {
        "procession_id": procession_id,
        "official_number": pandal[1],
        "has_dj": has_dj,
        "status": "queued",
        "sensitive_zone_check": zone_check,
    }


@procession_router.post("/{procession_id}/ping")
async def record_procession_ping(procession_id: str, location: Coordinate):
    with _db_connection() as connection:
        row = connection.execute(
            """
            WITH previous AS (
                SELECT last_point FROM processions
                WHERE id = %s AND status <> 'completed'
            )
            UPDATE processions AS active
            SET last_point = ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                location_updated_at = now(),
                status = CASE WHEN active.status = 'queued' THEN 'in_progress' ELSE active.status END
            FROM pandals AS pandal
            WHERE active.id = %s AND active.status <> 'completed'
              AND active.pandal_id = pandal.id
            RETURNING active.pandal_id, active.has_dj,
                      (SELECT ST_AsGeoJSON(last_point) FROM previous),
                      pandal.official_number
            """,
            (procession_id, location.lon, location.lat, procession_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Active procession not found.")
    point_geometry = {
        "type": "Point",
        "coordinates": [location.lon, location.lat],
    }
    current_zone_check = check_sensitive_zones(point_geometry)
    previous_zone_check = {"status": "clear"}
    if row[2]:
        previous_zone_check = check_sensitive_zones(json.loads(row[2]))
    entered_zone = (
        current_zone_check["status"] == "alert"
        and previous_zone_check["status"] != "alert"
    )
    local_now = datetime.now(LOCAL_TIMEZONE)
    noise_violation = None
    if row[1] and local_now.time() >= time(22, 0):
        with _db_connection() as connection:
            inserted = connection.execute(
                """
                INSERT INTO noise_violations (
                    id, pandal_id, procession_id, observed_at, event_date, is_simulation
                )
                VALUES (%s, %s, %s, %s, %s, FALSE)
                ON CONFLICT DO NOTHING
                RETURNING id
                """,
                (
                    str(uuid.uuid4()),
                    row[0],
                    procession_id,
                    local_now.astimezone(timezone.utc),
                    local_now.date(),
                ),
            ).fetchone()
            if inserted:
                noise_violation = {
                    "id": inserted[0],
                    "type": "DJ_AFTER_10PM",
                    "official_number": connection.execute(
                        "SELECT official_number FROM pandals WHERE id = %s",
                        (row[0],),
                    ).fetchone()[0],
                }
    if entered_zone:
        await events.broadcast(
            {
                "type": "SENSITIVE_ZONE_ENTRY",
                "procession_id": procession_id,
                "official_number": row[3],
                "message": SENSITIVE_ZONE_ALERT,
                "zones": current_zone_check["zones"],
            }
        )
    if noise_violation:
        await events.broadcast(
            {
                "type": "DJ_NOISE_VIOLATION",
                "procession_id": procession_id,
                "official_number": row[3],
                "message": "DJ/SOUND SYSTEM ACTIVE AFTER 10:00 PM CUTOFF.",
                **noise_violation,
            }
        )
    return {
        "procession_id": procession_id,
        "official_number": row[3],
        "accepted": True,
        "sensitive_zone": current_zone_check,
        "entered_sensitive_zone": entered_zone,
        "noise_violation": noise_violation,
    }


@procession_router.patch("/{procession_id}/complete")
async def complete_procession(procession_id: str):
    with _db_connection() as connection:
        row = connection.execute(
            """
            UPDATE processions
            SET status = 'completed'
            WHERE id = %s AND status <> 'completed'
            RETURNING id
            """,
            (procession_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Active procession not found.")
    await events.broadcast(
        {"type": "PROCESSION_COMPLETED", "procession_id": procession_id}
    )
    return {"procession_id": procession_id, "status": "completed"}


def _run_noise_monitor(simulate_past_10pm: bool) -> dict:
    local_now = datetime.now(LOCAL_TIMEZONE)
    after_cutoff = simulate_past_10pm or local_now.time() >= time(22, 0)
    with _db_connection() as connection:
        active = connection.execute(
            """
            SELECT DISTINCT pandal.id, pandal.official_number, pandal.name,
                   procession.id
            FROM pandals AS pandal
            LEFT JOIN processions AS procession
              ON procession.pandal_id = pandal.id
             AND procession.status IN ('queued', 'in_progress')
            WHERE (pandal.has_dj IS TRUE OR procession.has_dj IS TRUE)
              AND (
                  (pandal.installation_date <= %s AND pandal.immersion_date >= %s)
                  OR procession.id IS NOT NULL
              )
            ORDER BY pandal.official_number
            """,
            (local_now.date(), local_now.date()),
        ).fetchall()
        violations = []
        if after_cutoff:
            for row in active:
                inserted = connection.execute(
                    """
                    INSERT INTO noise_violations (
                        id, pandal_id, procession_id, observed_at, event_date, is_simulation
                    )
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT DO NOTHING
                    RETURNING id
                    """,
                    (
                        str(uuid.uuid4()),
                        row[0],
                        row[3],
                        local_now.astimezone(timezone.utc),
                        local_now.date(),
                        simulate_past_10pm,
                    ),
                ).fetchone()
                violations.append(
                    {
                        "id": inserted[0] if inserted else None,
                        "official_number": row[1],
                        "pandal_name": row[2],
                        "procession_id": row[3],
                        "is_simulation": simulate_past_10pm,
                    }
                )
    return {
        "local_time": local_now.isoformat(),
        "after_10pm": after_cutoff,
        "is_simulation": simulate_past_10pm,
        "active_dj_pandals": [
            {
                "official_number": row[1],
                "pandal_name": row[2],
                "procession_id": row[3],
            }
            for row in active
        ],
        "violations": violations,
    }


@router.post("/noise-monitor")
async def run_noise_monitor(request: NoiseMonitorRequest):
    result = await asyncio.to_thread(
        _run_noise_monitor, request.simulate_past_10pm
    )
    for violation in result["violations"]:
        if not violation["id"]:
            continue
        await events.broadcast(
            {
                "type": "DJ_NOISE_VIOLATION",
                "message": "DJ/SOUND SYSTEM ACTIVE AFTER 10:00 PM CUTOFF.",
                **violation,
            }
        )
    return result


async def noise_cutoff_monitor():
    while True:
        await asyncio.sleep(60)
        try:
            result = await asyncio.to_thread(_run_noise_monitor, False)
            for violation in result["violations"]:
                if violation["id"]:
                    await events.broadcast(
                        {
                            "type": "DJ_NOISE_VIOLATION",
                            "message": "DJ/SOUND SYSTEM ACTIVE AFTER 10:00 PM CUTOFF.",
                            **violation,
                        }
                    )
        except HTTPException:
            logger.warning("Scheduled DJ cutoff check could not reach PostGIS", exc_info=True)
        except asyncio.CancelledError:
            raise


@emergency_router.websocket("/operations/events")
async def operations_events(websocket: WebSocket):
    await events.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        events.disconnect(websocket)
