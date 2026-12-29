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
        status IN ('pending', 'approved', 'rejected', 'modification_requested')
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
