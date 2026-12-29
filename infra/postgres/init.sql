CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS gis_features (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    geom geometry(Point, 4326) NOT NULL,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_simulation BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE gis_features
    ADD COLUMN IF NOT EXISTS is_simulation BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE gis_features
SET is_simulation = TRUE
WHERE source = 'sample';

CREATE INDEX IF NOT EXISTS gis_features_geom_idx
    ON gis_features USING GIST (geom);

CREATE INDEX IF NOT EXISTS gis_features_category_idx
    ON gis_features (category);

CREATE INDEX IF NOT EXISTS gis_features_is_simulation_idx
    ON gis_features (is_simulation);

CREATE TABLE IF NOT EXISTS simulation_runs (
    id TEXT PRIMARY KEY,
    pandal_name TEXT NOT NULL,
    idol_height_m NUMERIC(5, 2) NOT NULL CHECK (idol_height_m > 0),
    trailer_height_m NUMERIC(5, 2) NOT NULL CHECK (trailer_height_m >= 0),
    route_geom geometry(LineString, 4326) NOT NULL,
    route_geojson JSONB NOT NULL,
    route_distance_m DOUBLE PRECISION NOT NULL CHECK (route_distance_m > 0),
    route_duration_s DOUBLE PRECISION NOT NULL CHECK (route_duration_s > 0),
    route_source TEXT NOT NULL CHECK (route_source = 'osrm'),
    osm_source TEXT NOT NULL CHECK (osm_source IN ('live_osm_api', 'cached_osm')),
    is_simulation BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_simulation IS TRUE),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS simulation_runs_route_geom_idx
    ON simulation_runs USING GIST (route_geom);

CREATE INDEX IF NOT EXISTS simulation_runs_is_simulation_idx
    ON simulation_runs (is_simulation);

CREATE TABLE IF NOT EXISTS simulation_pings (
    id BIGSERIAL PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES simulation_runs(id) ON DELETE CASCADE,
    geom geometry(Point, 4326) NOT NULL,
    distance_m DOUBLE PRECISION NOT NULL CHECK (distance_m >= 0),
    off_route BOOLEAN NOT NULL,
    is_simulation BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_simulation IS TRUE),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS simulation_pings_run_idx
    ON simulation_pings (run_id, created_at);

CREATE INDEX IF NOT EXISTS simulation_pings_geom_idx
    ON simulation_pings USING GIST (geom);

CREATE TABLE IF NOT EXISTS pandal_number_counters (
    station_code TEXT PRIMARY KEY CHECK (station_code ~ '^[A-Z0-9]{2,8}$'),
    next_value BIGINT NOT NULL DEFAULT 1 CHECK (next_value > 0)
);

CREATE TABLE IF NOT EXISTS pandals (
    id TEXT PRIMARY KEY,
    official_number TEXT NOT NULL UNIQUE,
    station_code TEXT NOT NULL CHECK (station_code ~ '^[A-Z0-9]{2,8}$'),
    name TEXT NOT NULL,
    committee_name TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL CHECK (category IN ('A', 'B', 'C')),
    category_suggested TEXT NOT NULL CHECK (category_suggested IN ('A', 'B', 'C')),
    category_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    category_override_note TEXT NOT NULL DEFAULT '',
    expected_crowd INTEGER NOT NULL CHECK (expected_crowd >= 0),
    past_incidents_count INTEGER NOT NULL DEFAULT 0 CHECK (past_incidents_count >= 0),
    past_fights_notes TEXT NOT NULL DEFAULT '',
    historical_troops_needed INTEGER NOT NULL DEFAULT 0 CHECK (historical_troops_needed >= 0),
    land_type TEXT NOT NULL CHECK (land_type IN ('Government', 'Public_Road', 'Private', 'Unknown')),
    is_disputed BOOLEAN NOT NULL DEFAULT FALSE,
    landowner_noc_uploaded BOOLEAN NOT NULL DEFAULT FALSE,
    installation_date DATE NOT NULL,
    immersion_day_wave TEXT NOT NULL CHECK (
        immersion_day_wave IN ('day_1', 'day_3', 'day_5', 'day_7', 'day_11', 'day_21', 'day_40_50_custom')
    ),
    custom_wave_label TEXT NOT NULL DEFAULT '',
    immersion_date DATE NOT NULL,
    has_dj BOOLEAN NOT NULL DEFAULT FALSE,
    registration_type TEXT NOT NULL DEFAULT 'registered' CHECK (
        registration_type IN ('registered', 'surveyed', 'unregistered_field_spot')
    ),
    field_photo_object_key TEXT,
    geom geometry(Point, 4326) NOT NULL,
    is_simulation BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (immersion_date >= installation_date),
    CHECK (immersion_day_wave <> 'day_40_50_custom' OR custom_wave_label <> '')
);

ALTER TABLE pandals
    ADD COLUMN IF NOT EXISTS category_override_note TEXT NOT NULL DEFAULT '';

ALTER TABLE pandals
    DROP CONSTRAINT IF EXISTS pandals_land_type_check;

ALTER TABLE pandals
    ADD CONSTRAINT pandals_land_type_check
    CHECK (land_type IN ('Government', 'Public_Road', 'Private', 'Unknown'));

CREATE INDEX IF NOT EXISTS pandals_geom_idx ON pandals USING GIST (geom);
CREATE INDEX IF NOT EXISTS pandals_category_idx ON pandals (category);
CREATE INDEX IF NOT EXISTS pandals_immersion_wave_idx ON pandals (immersion_day_wave);
CREATE INDEX IF NOT EXISTS pandals_is_simulation_idx ON pandals (is_simulation);

CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY,
    pandal_id TEXT NOT NULL UNIQUE REFERENCES pandals(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'approved', 'rejected', 'modification_requested', 'on_hold')
    ),
    officer_remarks TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS application_clearances (
    application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    department TEXT NOT NULL CHECK (
        department IN ('police', 'electricity_mescom', 'fire', 'municipal')
    ),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    remarks TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (application_id, department)
);

CREATE TABLE IF NOT EXISTS processions (
    id TEXT PRIMARY KEY,
    pandal_id TEXT NOT NULL REFERENCES pandals(id) ON DELETE CASCADE,
    route_geom geometry(LineString, 4326) NOT NULL,
    has_dj BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (
        status IN ('queued', 'in_progress', 'completed')
    ),
    last_point geometry(Point, 4326),
    location_updated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS processions_route_geom_idx
    ON processions USING GIST (route_geom);
CREATE INDEX IF NOT EXISTS processions_last_point_idx
    ON processions USING GIST (last_point);
CREATE INDEX IF NOT EXISTS processions_status_idx ON processions (status);

CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY,
    pandal_id TEXT REFERENCES pandals(id) ON DELETE SET NULL,
    procession_id TEXT REFERENCES processions(id) ON DELETE SET NULL,
    official_number TEXT NOT NULL DEFAULT '',
    incident_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    status TEXT NOT NULL DEFAULT 'new' CHECK (
        status IN ('new', 'acknowledged', 'closed')
    ),
    description TEXT NOT NULL DEFAULT '',
    geom geometry(Point, 4326) NOT NULL,
    is_simulation BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS incidents_geom_idx ON incidents USING GIST (geom);
CREATE INDEX IF NOT EXISTS incidents_status_severity_idx ON incidents (status, severity);
CREATE INDEX IF NOT EXISTS incidents_is_simulation_idx ON incidents (is_simulation);

CREATE TABLE IF NOT EXISTS police_forces (
    id TEXT PRIMARY KEY,
    unit_name TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL CHECK (type IN ('KSRP', 'DAR', 'Civil')),
    status TEXT NOT NULL DEFAULT 'standby' CHECK (status IN ('standby', 'deployed')),
    geom geometry(Point, 4326) NOT NULL,
    assigned_incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS police_forces_geom_idx ON police_forces USING GIST (geom);
CREATE INDEX IF NOT EXISTS police_forces_status_idx ON police_forces (status);

CREATE TABLE IF NOT EXISTS noise_violations (
    id TEXT PRIMARY KEY,
    pandal_id TEXT NOT NULL REFERENCES pandals(id) ON DELETE CASCADE,
    procession_id TEXT REFERENCES processions(id) ON DELETE SET NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    event_date DATE NOT NULL DEFAULT CURRENT_DATE,
    is_simulation BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS noise_violations_pandal_idx
    ON noise_violations (pandal_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS noise_violations_is_simulation_idx
    ON noise_violations (is_simulation);
CREATE UNIQUE INDEX IF NOT EXISTS noise_violations_daily_dedup_idx
    ON noise_violations (pandal_id, COALESCE(procession_id, ''), event_date, is_simulation);

CREATE TABLE IF NOT EXISTS permission_certificates (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    payload JSONB NOT NULL,
    signature TEXT NOT NULL,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- PS-03 Full Lifecycle Extensions (idempotent & additive)
-- ============================================================

CREATE TABLE IF NOT EXISTS police_stations (
    code TEXT PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{2,8}$'),
    name TEXT NOT NULL,
    division TEXT NOT NULL DEFAULT 'Shivamogga City',
    contact_number TEXT NOT NULL DEFAULT '',
    lat DOUBLE PRECISION NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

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
);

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
);

CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity_type, entity_id);

ALTER TABLE pandals ADD COLUMN IF NOT EXISTS owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS organiser_name TEXT NOT NULL DEFAULT '';
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS organiser_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS event_timings TEXT NOT NULL DEFAULT '';
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified';
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_by TEXT NOT NULL DEFAULT '';
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_lat DOUBLE PRECISION;
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_lon DOUBLE PRECISION;
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verification_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS verification_photo_key TEXT;
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS festival_year INTEGER NOT NULL DEFAULT 2026;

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
);

CREATE INDEX IF NOT EXISTS pandal_documents_pandal_idx ON pandal_documents (pandal_id);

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
    data_source TEXT NOT NULL DEFAULT 'osm_water',
    verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified')),
    verified_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS immersion_points_geom_idx ON immersion_points USING GIST (geom);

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
);

CREATE INDEX IF NOT EXISTS immersion_slots_point_date_idx ON immersion_slots (immersion_point_id, slot_date);

ALTER TABLE processions ADD COLUMN IF NOT EXISTS start_name TEXT NOT NULL DEFAULT '';
ALTER TABLE processions ADD COLUMN IF NOT EXISTS end_name TEXT NOT NULL DEFAULT '';
ALTER TABLE processions ADD COLUMN IF NOT EXISTS waypoints_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS scheduled_start TIMESTAMPTZ;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS estimated_duration_min INTEGER;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE processions ADD COLUMN IF NOT EXISTS reviewed_by TEXT NOT NULL DEFAULT '';
ALTER TABLE processions ADD COLUMN IF NOT EXISTS review_remarks TEXT NOT NULL DEFAULT '';
ALTER TABLE processions ADD COLUMN IF NOT EXISTS submitted_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS immersion_point_id TEXT REFERENCES immersion_points(id) ON DELETE SET NULL;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS distance_m DOUBLE PRECISION;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS alt_route_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE processions ADD COLUMN IF NOT EXISTS route_geojson JSONB;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS sensitive_zone_status TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE processions ADD COLUMN IF NOT EXISTS congestion_note TEXT NOT NULL DEFAULT '';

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
);

CREATE INDEX IF NOT EXISTS safety_inspections_pandal_idx ON safety_inspections (pandal_id, inspected_at DESC);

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
);

CREATE INDEX IF NOT EXISTS corrective_actions_pandal_idx ON corrective_actions (pandal_id, status);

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
);

CREATE INDEX IF NOT EXISTS grievances_status_idx ON grievances (status, auto_priority, created_at DESC);
CREATE INDEX IF NOT EXISTS grievances_station_idx ON grievances (station_code);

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
);

CREATE INDEX IF NOT EXISTS alerts_created_idx ON alerts (created_at DESC);

CREATE TABLE IF NOT EXISTS platform_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by TEXT NOT NULL DEFAULT 'system',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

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
);

CREATE TABLE IF NOT EXISTS grievance_counters (
    year INTEGER PRIMARY KEY,
    next_value BIGINT NOT NULL DEFAULT 1
);

ALTER TABLE applications ADD COLUMN IF NOT EXISTS decided_by TEXT NOT NULL DEFAULT '';
ALTER TABLE applications ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;
ALTER TABLE permission_certificates ADD COLUMN IF NOT EXISTS revoked BOOLEAN NOT NULL DEFAULT FALSE;

-- Module 3 full real-time extensions: road restrictions & route sharing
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
);

CREATE INDEX IF NOT EXISTS road_restrictions_geom_idx ON road_restrictions USING GIST (geom);

CREATE TABLE IF NOT EXISTS route_shares (
    id TEXT PRIMARY KEY,
    procession_id TEXT NOT NULL REFERENCES processions(id) ON DELETE CASCADE,
    recipient_unit TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    shared_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS route_shares_procession_idx ON route_shares (procession_id, created_at DESC);

ALTER TABLE processions ADD COLUMN IF NOT EXISTS alt_route_geojson JSONB;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS restriction_warnings JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS nearby_facilities JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ============================================================
-- PS-03 Team Innovations: Safe Passage, Watchdog, QR Complaint,
-- "Me Too" Complaint Merging & Explainable Risk Score
-- ============================================================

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
);

CREATE INDEX IF NOT EXISTS route_hazards_geom_idx ON route_hazards USING GIST (geom);

ALTER TABLE pandals ADD COLUMN IF NOT EXISTS idol_height_m NUMERIC(5, 2) NOT NULL DEFAULT 3.0;
ALTER TABLE pandals ADD COLUMN IF NOT EXISTS trailer_height_m NUMERIC(5, 2) NOT NULL DEFAULT 1.5;

ALTER TABLE incidents ADD COLUMN IF NOT EXISTS report_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS last_report_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE grievances ADD COLUMN IF NOT EXISTS merged_incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL;
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'web_portal';

ALTER TABLE processions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS stopped_since TIMESTAMPTZ;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS off_route_flag BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS last_off_route_m DOUBLE PRECISION;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS hospital_warnings JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE processions ADD COLUMN IF NOT EXISTS safe_passage_status TEXT NOT NULL DEFAULT 'unchecked';

