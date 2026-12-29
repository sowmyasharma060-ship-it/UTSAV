CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS gis_features (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    geom geometry(Point, 4326) NOT NULL,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gis_features_geom_idx
    ON gis_features USING GIST (geom);

CREATE INDEX IF NOT EXISTS gis_features_category_idx
    ON gis_features (category);
