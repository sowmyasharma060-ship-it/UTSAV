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
