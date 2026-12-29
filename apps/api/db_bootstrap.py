"""Idempotent database schema migrations, station seeds, and demo account bootstrap."""

import json
import logging
import os

import psycopg
from psycopg.types.json import Jsonb

from auth import hash_password

logger = logging.getLogger(__name__)

MIGRATION_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS police_stations (
        code TEXT PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{2,8}$'),
        name TEXT NOT NULL,
        division TEXT NOT NULL DEFAULT 'Shivamogga City',
        contact_number TEXT NOT NULL DEFAULT '',
        lat DOUBLE PRECISION NOT NULL,
        lon DOUBLE PRECISION NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'officer', 'organiser')),
        station_code TEXT REFERENCES police_stations(code) ON DELETE SET NULL,
        committee_name TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGSERIAL PRIMARY KEY,
        actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        actor_email TEXT NOT NULL DEFAULT 'system',
        actor_role TEXT NOT NULL DEFAULT 'system',
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL DEFAULT '',
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC)",
    "CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity_type, entity_id)",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS organiser_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS organiser_phone TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS event_timings TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified'",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_by TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_lat DOUBLE PRECISION",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_lon DOUBLE PRECISION",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verification_notes TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verification_photo_key TEXT",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS festival_year INTEGER NOT NULL DEFAULT 2026",
    """
    CREATE TABLE IF NOT EXISTS pandal_documents (
        id TEXT PRIMARY KEY,
        pandal_id TEXT NOT NULL REFERENCES pandals(id) ON DELETE CASCADE,
        doc_type TEXT NOT NULL CHECK (
            doc_type IN ('identity_proof', 'committee_details', 'landowner_noc', 'site_photo', 'supporting')
        ),
        original_filename TEXT NOT NULL,
        content_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
        object_key TEXT NOT NULL,
        uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS pandal_documents_pandal_idx ON pandal_documents (pandal_id)",
    """
    CREATE TABLE IF NOT EXISTS immersion_points (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        water_body TEXT NOT NULL,
        station_code TEXT REFERENCES police_stations(code) ON DELETE SET NULL,
        lat DOUBLE PRECISION NOT NULL,
        lon DOUBLE PRECISION NOT NULL,
        geom geometry(Point, 4326) NOT NULL,
        capacity_per_slot INTEGER NOT NULL DEFAULT 10 CHECK (capacity_per_slot > 0),
        facilities JSONB NOT NULL DEFAULT '[]'::jsonb,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'restricted', 'closed')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS immersion_points_geom_idx ON immersion_points USING GIST (geom)",
    """
    CREATE TABLE IF NOT EXISTS immersion_slots (
        id TEXT PRIMARY KEY,
        immersion_point_id TEXT NOT NULL REFERENCES immersion_points(id) ON DELETE CASCADE,
        pandal_id TEXT NOT NULL REFERENCES pandals(id) ON DELETE CASCADE,
        slot_date DATE NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'scheduled' CHECK (
            status IN ('scheduled', 'in_transit', 'immersed', 'cancelled')
        ),
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS immersion_slots_point_date_idx ON immersion_slots (immersion_point_id, slot_date)",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS start_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS end_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS waypoints_json JSONB NOT NULL DEFAULT '[]'::jsonb",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS scheduled_start TIMESTAMPTZ",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS estimated_duration_min INTEGER",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending'",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS reviewed_by TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS review_remarks TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS submitted_by TEXT REFERENCES users(id) ON DELETE SET NULL",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS immersion_point_id TEXT REFERENCES immersion_points(id) ON DELETE SET NULL",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS distance_m DOUBLE PRECISION",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS alt_route_notes TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS route_geojson JSONB",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS sensitive_zone_status TEXT NOT NULL DEFAULT 'unknown'",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS congestion_note TEXT NOT NULL DEFAULT ''",
    """
    CREATE TABLE IF NOT EXISTS safety_inspections (
        id TEXT PRIMARY KEY,
        pandal_id TEXT NOT NULL REFERENCES pandals(id) ON DELETE CASCADE,
        inspector_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        inspector_name TEXT NOT NULL DEFAULT '',
        electrical_status TEXT NOT NULL CHECK (electrical_status IN ('pass', 'warn', 'fail')),
        fire_status TEXT NOT NULL CHECK (fire_status IN ('pass', 'warn', 'fail')),
        structural_status TEXT NOT NULL CHECK (structural_status IN ('pass', 'warn', 'fail')),
        crowd_status TEXT NOT NULL CHECK (crowd_status IN ('pass', 'warn', 'fail')),
        checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
        overall_status TEXT NOT NULL CHECK (overall_status IN ('pass', 'deficiencies_found', 'fail')),
        observations TEXT NOT NULL DEFAULT '',
        ai_preliminary_note TEXT NOT NULL DEFAULT '',
        photo_object_key TEXT,
        lat DOUBLE PRECISION,
        lon DOUBLE PRECISION,
        inspected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS safety_inspections_pandal_idx ON safety_inspections (pandal_id, inspected_at DESC)",
    """
    CREATE TABLE IF NOT EXISTS corrective_actions (
        id TEXT PRIMARY KEY,
        inspection_id TEXT NOT NULL REFERENCES safety_inspections(id) ON DELETE CASCADE,
        pandal_id TEXT NOT NULL REFERENCES pandals(id) ON DELETE CASCADE,
        category TEXT NOT NULL DEFAULT 'general',
        issue_summary TEXT NOT NULL,
        action_taken TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'submitted', 'verified', 'closed')),
        due_date DATE,
        updated_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS corrective_actions_pandal_idx ON corrective_actions (pandal_id, status)",
    """
    CREATE TABLE IF NOT EXISTS grievances (
        id TEXT PRIMARY KEY,
        tracking_code TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL CHECK (category IN ('noise', 'traffic', 'nuisance', 'safety', 'sanitation', 'other')),
        auto_priority TEXT NOT NULL DEFAULT 'medium' CHECK (auto_priority IN ('low', 'medium', 'high', 'critical')),
        ai_classification_note TEXT NOT NULL DEFAULT '',
        station_code TEXT REFERENCES police_stations(code) ON DELETE SET NULL,
        pandal_id TEXT REFERENCES pandals(id) ON DELETE SET NULL,
        description TEXT NOT NULL,
        reporter_name TEXT NOT NULL DEFAULT 'Anonymous',
        reporter_phone TEXT NOT NULL DEFAULT '',
        lat DOUBLE PRECISION,
        lon DOUBLE PRECISION,
        geom geometry(Point, 4326),
        photo_object_key TEXT,
        status TEXT NOT NULL DEFAULT 'submitted' CHECK (
            status IN ('submitted', 'acknowledged', 'in_progress', 'resolved', 'closed')
        ),
        assigned_officer TEXT NOT NULL DEFAULT '',
        action_taken TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS grievances_status_idx ON grievances (status, auto_priority, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS grievances_station_idx ON grievances (station_code)",
    """
    CREATE TABLE IF NOT EXISTS alerts (
        id TEXT PRIMARY KEY,
        alert_type TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        entity_type TEXT NOT NULL DEFAULT '',
        entity_id TEXT NOT NULL DEFAULT '',
        acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
        acknowledged_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS alerts_created_idx ON alerts (created_at DESC)",
    """
    CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_by TEXT NOT NULL DEFAULT 'system',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS historical_records (
        id TEXT PRIMARY KEY,
        festival_year INTEGER NOT NULL,
        station_code TEXT NOT NULL,
        total_pandals INTEGER NOT NULL DEFAULT 0,
        total_approved INTEGER NOT NULL DEFAULT 0,
        total_rejected INTEGER NOT NULL DEFAULT 0,
        total_incidents INTEGER NOT NULL DEFAULT 0,
        total_grievances INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (festival_year, station_code)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS grievance_counters (
        year INTEGER PRIMARY KEY,
        next_value BIGINT NOT NULL DEFAULT 1
    )
    """,
    "ALTER TABLE applications ADD COLUMN IF NOT EXISTS decided_by TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE applications ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ",
    "ALTER TABLE permission_certificates ADD COLUMN IF NOT EXISTS revoked BOOLEAN NOT NULL DEFAULT FALSE",
    """
    CREATE TABLE IF NOT EXISTS road_restrictions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        restriction_type TEXT NOT NULL CHECK (
            restriction_type IN ('closure', 'one_way', 'barricade', 'heavy_vehicle_ban', 'height_limit', 'construction')
        ),
        severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'critical')),
        description TEXT NOT NULL DEFAULT '',
        radius_m DOUBLE PRECISION NOT NULL DEFAULT 80 CHECK (radius_m >= 10 AND radius_m <= 1000),
        clearance_m DOUBLE PRECISION,
        lat DOUBLE PRECISION NOT NULL,
        lon DOUBLE PRECISION NOT NULL,
        geom geometry(Point, 4326) NOT NULL,
        active_from TIMESTAMPTZ,
        active_to TIMESTAMPTZ,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS road_restrictions_geom_idx ON road_restrictions USING GIST (geom)",
    """
    CREATE TABLE IF NOT EXISTS route_shares (
        id TEXT PRIMARY KEY,
        procession_id TEXT NOT NULL REFERENCES processions(id) ON DELETE CASCADE,
        recipient_unit TEXT NOT NULL DEFAULT '',
        department TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        shared_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS route_shares_procession_idx ON route_shares (procession_id, created_at DESC)",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS alt_route_geojson JSONB",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS restriction_warnings JSONB NOT NULL DEFAULT '[]'::jsonb",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS nearby_facilities JSONB NOT NULL DEFAULT '[]'::jsonb",
    "ALTER TABLE immersion_points ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'osm_water'",
    "ALTER TABLE immersion_points ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified'",
    "ALTER TABLE immersion_points ADD COLUMN IF NOT EXISTS verified_by TEXT NOT NULL DEFAULT ''",
    """
    CREATE TABLE IF NOT EXISTS route_hazards (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('low_wire', 'arch', 'tree_branch', 'bridge', 'narrow_road', 'other')),
        title TEXT NOT NULL,
        clearance_m NUMERIC(5, 2) NOT NULL CHECK (clearance_m > 0),
        measured_by TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'officer_measured' CHECK (source IN ('mescom_verified', 'officer_measured', 'municipal_verified')),
        notes TEXT NOT NULL DEFAULT '',
        lat DOUBLE PRECISION NOT NULL,
        lon DOUBLE PRECISION NOT NULL,
        geom geometry(Point, 4326) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        measured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS route_hazards_geom_idx ON route_hazards USING GIST (geom)",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS idol_height_m NUMERIC(5, 2) NOT NULL DEFAULT 3.0",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS trailer_height_m NUMERIC(5, 2) NOT NULL DEFAULT 1.5",
    "ALTER TABLE incidents ADD COLUMN IF NOT EXISTS report_count INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE incidents ADD COLUMN IF NOT EXISTS last_report_at TIMESTAMPTZ NOT NULL DEFAULT now()",
    "ALTER TABLE grievances ADD COLUMN IF NOT EXISTS merged_incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL",
    "ALTER TABLE grievances ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'web_portal'",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS stopped_since TIMESTAMPTZ",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS off_route_flag BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS last_off_route_m DOUBLE PRECISION",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS hospital_warnings JSONB NOT NULL DEFAULT '[]'::jsonb",
    "ALTER TABLE processions ADD COLUMN IF NOT EXISTS safe_passage_status TEXT NOT NULL DEFAULT 'unchecked'",
    "ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_status_check",
    "ALTER TABLE applications ADD CONSTRAINT applications_status_check CHECK (status IN ('pending', 'approved', 'rejected', 'modification_requested', 'on_hold'))",
    """
    CREATE TABLE IF NOT EXISTS public_reference_records (
        id TEXT PRIMARY KEY,
        record_type TEXT NOT NULL CHECK (
            record_type IN ('corridor', 'checkpoint', 'road_closure_advisory', 'ward_immersion', 'security_deployment')
        ),
        festival_year INTEGER NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_date TEXT NOT NULL DEFAULT '',
        verification_note TEXT NOT NULL DEFAULT 'Public news/advisory record — not a live active order',
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        geometry_geojson JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "ALTER TABLE permission_certificates ADD COLUMN IF NOT EXISTS ed25519_signature TEXT",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS assisted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS assisted_consent_note TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE pandals ADD COLUMN IF NOT EXISTS rapid_log_notes TEXT NOT NULL DEFAULT ''",
    """
    CREATE TABLE IF NOT EXISTS unreg_number_counters (
        station_code TEXT PRIMARY KEY CHECK (station_code ~ '^[A-Z0-9]{2,8}$'),
        next_value BIGINT NOT NULL DEFAULT 1 CHECK (next_value > 0)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS procession_track_points (
        id BIGSERIAL PRIMARY KEY,
        procession_id TEXT NOT NULL REFERENCES processions(id) ON DELETE CASCADE,
        lat DOUBLE PRECISION NOT NULL,
        lon DOUBLE PRECISION NOT NULL,
        geom geometry(Point, 4326) NOT NULL,
        off_route_m DOUBLE PRECISION NOT NULL DEFAULT 0,
        off_route BOOLEAN NOT NULL DEFAULT FALSE,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS procession_track_points_proc_idx ON procession_track_points (procession_id, recorded_at ASC)",
    """
    CREATE TABLE IF NOT EXISTS procession_checkpoints (
        id TEXT PRIMARY KEY,
        procession_id TEXT NOT NULL REFERENCES processions(id) ON DELETE CASCADE,
        pandal_id TEXT NOT NULL REFERENCES pandals(id) ON DELETE CASCADE,
        uploaded_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        uploaded_by_name TEXT NOT NULL DEFAULT '',
        lat DOUBLE PRECISION NOT NULL,
        lon DOUBLE PRECISION NOT NULL,
        geom geometry(Point, 4326) NOT NULL,
        distance_from_route_m DOUBLE PRECISION NOT NULL DEFAULT 0,
        caption TEXT NOT NULL DEFAULT '',
        photo_object_key TEXT NOT NULL,
        photo_content_type TEXT NOT NULL DEFAULT 'image/jpeg',
        captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS procession_checkpoints_proc_idx ON procession_checkpoints (procession_id, captured_at DESC)",
    "CREATE INDEX IF NOT EXISTS procession_checkpoints_pandal_idx ON procession_checkpoints (pandal_id, captured_at DESC)",
]

DEFAULT_STATIONS = [
    ("SMGT", "Shivamogga Town Police Station", "Shivamogga City", "08182-222230", 13.9316, 75.5680),
    ("KOTE", "Kote Police Station", "Shivamogga City", "08182-222245", 13.9245, 75.5742),
    ("DODD", "Doddapete Police Station", "Shivamogga City", "08182-222252", 13.9362, 75.5718),
    ("JAYA", "Jayanagar Police Station", "Shivamogga City", "08182-222264", 13.9438, 75.5579),
    ("TUNG", "Tunganagar Police Station", "Shivamogga City", "08182-222271", 13.9188, 75.5586),
    ("VINY", "Vinobhanagar Police Station", "Shivamogga City", "08182-222288", 13.9491, 75.5638),
]

DEFAULT_IMMERSION_POINTS = [
    (
        "imm-tunga-kote",
        "Tunga River — Kote Bank",
        "Tunga River (OSM way/146628063)",
        "KOTE",
        13.925323,
        75.582609,
        12,
        ["Crane", "Floodlights", "Lifeguards", "Barricading", "Fire Tender", "Ambulance"],
        "osm_water",
        "unverified",
    ),
    (
        "imm-tunga-bheema",
        "Tunga River — Bheemana Katte",
        "Tunga River (OSM way/146628063)",
        "SMGT",
        13.927546,
        75.586120,
        10,
        ["Crane", "Floodlights", "Lifeguards", "Parking", "Medical Aid"],
        "osm_water",
        "unverified",
    ),
    (
        "imm-gopi-tank",
        "Mandli / Gopala Water Body",
        "OSM natural=water (Mandli)",
        "TUNG",
        13.920233,
        75.547930,
        8,
        ["Eco-Tank", "Floodlights", "Volunteer Desk", "Waste Collection"],
        "osm_water",
        "unverified",
    ),
    (
        "imm-alkola-tank",
        "Navule Lake",
        "Navule Lake (OSM way/150294591)",
        "VINY",
        13.956593,
        75.577086,
        6,
        ["Floodlights", "Traffic Diversion", "Waste Collection"],
        "osm_water",
        "unverified",
    ),
]

DEFAULT_SETTINGS = {
    "dj_cutoff_time": {"hour": 22, "minute": 0, "timezone": "Asia/Kolkata"},
    "overlap_radius_m": {"value": 100},
    "sensitive_buffer_m": {"value": 100},
    "active_festival_year": {"value": 2026},
    "district_name": {"value": "Shivamogga District Police"},
}

DEMO_USERS = [
    (
        "usr-admin-demo",
        "admin@shivamoggapolice.demo",
        "SP Control Room Admin",
        "08182-222200",
        "Admin@2026!",
        "admin",
        "SMGT",
        "Shivamogga District Police",
    ),
    (
        "usr-officer-demo",
        "officer@shivamoggapolice.demo",
        "PSI Mahesh Gowda",
        "9845000101",
        "Officer@2026!",
        "officer",
        "SMGT",
        "Shivamogga Town PS",
    ),
    (
        "usr-organiser-demo",
        "organiser@ganapathi.demo",
        "Ramesh Kulkarni",
        "9845000202",
        "Organiser@2026!",
        "organiser",
        "SMGT",
        "Gandhi Bazaar Mitra Mandali",
    ),
]


def bootstrap_database() -> None:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        logger.warning("DATABASE_URL not configured; skipping database bootstrap.")
        return

    with psycopg.connect(database_url, connect_timeout=5) as connection:
        for stmt in MIGRATION_STATEMENTS:
            connection.execute(stmt)

        for code, name, division, contact, lat, lon in DEFAULT_STATIONS:
            connection.execute(
                """
                INSERT INTO police_stations (code, name, division, contact_number, lat, lon)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (code) DO NOTHING
                """,
                (code, name, division, contact, lat, lon),
            )

        for point_id, name, water_body, station_code, lat, lon, cap, facilities, data_source, v_status in DEFAULT_IMMERSION_POINTS:
            connection.execute(
                """
                INSERT INTO immersion_points
                    (id, name, water_body, station_code, lat, lon, geom, capacity_per_slot, facilities, data_source, verification_status)
                VALUES
                    (%s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, %s, %s)
                ON CONFLICT (id) DO NOTHING
                """,
                (point_id, name, water_body, station_code, lat, lon, lon, lat, cap, Jsonb(facilities), data_source, v_status),
            )

        for key, val in DEFAULT_SETTINGS.items():
            connection.execute(
                """
                INSERT INTO platform_settings (key, value)
                VALUES (%s, %s)
                ON CONFLICT (key) DO NOTHING
                """,
                (key, Jsonb(val)),
            )

        user_count = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if user_count == 0:
            for uid, email, full_name, phone, password, role, station, committee in DEMO_USERS:
                connection.execute(
                    """
                    INSERT INTO users
                        (id, email, full_name, phone, password_hash, role, station_code, committee_name)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (email) DO NOTHING
                    """,
                    (uid, email, full_name, phone, hash_password(password), role, station, committee),
                )
        connection.commit()
    logger.info("Database schema bootstrap complete.")
