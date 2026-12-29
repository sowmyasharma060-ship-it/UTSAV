import json
import logging
import os

import psycopg

logger = logging.getLogger(__name__)

SENSITIVE_ZONE_RADIUS_M = 100
SENSITIVE_CATEGORIES = ("mosque", "religious_site")


def check_sensitive_zones(geometry: dict) -> dict:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        return {
            "status": "unavailable",
            "radius_m": SENSITIVE_ZONE_RADIUS_M,
            "zones": [],
            "message": "Sensitive-religious GIS data is unavailable; an officer must check the route.",
        }

    try:
        with psycopg.connect(database_url, connect_timeout=3) as connection:
            rows = connection.execute(
                """
                WITH route AS (
                    SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography AS geom
                )
                SELECT feature.id, feature.name, feature.category,
                       ROUND(ST_Distance(feature.geom::geography, route.geom)::numeric, 1)
                FROM gis_features AS feature CROSS JOIN route
                WHERE feature.is_simulation IS FALSE
                  AND feature.source IN ('openstreetmap', 'kgis_verified')
                  AND feature.category IN ('mosque', 'religious_site')
                  AND ST_DWithin(
                      feature.geom::geography, route.geom, %s
                  )
                ORDER BY ST_Distance(feature.geom::geography, route.geom)
                LIMIT 100
                """,
                (json.dumps(geometry), SENSITIVE_ZONE_RADIUS_M),
            ).fetchall()
    except (psycopg.Error, OSError):
        logger.warning("Unable to check sensitive religious zones", exc_info=True)
        return {
            "status": "unavailable",
            "radius_m": SENSITIVE_ZONE_RADIUS_M,
            "zones": [],
            "message": "Sensitive-religious GIS data is unavailable; an officer must check the route.",
        }

    zones = [
        {
            "id": row[0],
            "name": row[1],
            "category": row[2],
            "distance_m": float(row[3]),
        }
        for row in rows
    ]
    return {
        "status": "alert" if zones else "clear",
        "radius_m": SENSITIVE_ZONE_RADIUS_M,
        "zones": zones,
        "message": (
            "ENTERING SENSITIVE RELIGIOUS ZONE — DJ/SOUND MUST BE OFF"
            if zones
            else "No mapped sensitive religious site is within the route buffer; OSM coverage is not exhaustive."
        ),
    }
