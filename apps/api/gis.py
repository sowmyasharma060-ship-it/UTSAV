import json
import logging
import math
import os
from datetime import datetime, timezone
from typing import Annotated, Literal

import httpx
import psycopg
import redis
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from redis.exceptions import RedisError

from geo_safety import check_sensitive_zones

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/gis", tags=["gis"])

WEST, SOUTH, EAST, NORTH = 75.52, 13.88, 75.63, 13.98
OSM_BBOX = (SOUTH, WEST, NORTH, EAST)
OSM_CACHE_KEY = "gis:shivamogga:osm:v2"
OSM_CACHE_TTL = 300
OSM_ATTRIBUTION = "© OpenStreetMap contributors"


def _overpass_query() -> str:
    south, west, north, east = OSM_BBOX
    bbox = f"{south},{west},{north},{east}"
    return (
        "[out:json][timeout:25];("
        f'node["amenity"~"^(hospital|school|mosque|place_of_worship)$"]({bbox});'
        f'way["amenity"~"^(hospital|school|mosque|place_of_worship)$"]({bbox});'
        f'relation["amenity"~"^(hospital|school|mosque|place_of_worship)$"]({bbox});'
        f'node["natural"="water"]({bbox});'
        f'way["natural"="water"]({bbox});'
        f'relation["natural"="water"]({bbox});'
        f'way["waterway"="river"]({bbox});'
        f'relation["waterway"="river"]({bbox});'
        ");out center geom;"
    )


def _feature_from_osm(element: dict) -> dict | None:
    tags = element.get("tags")
    if not isinstance(tags, dict):
        tags = {}
    element_type = element.get("type")
    element_id = element.get("id")
    if element_type not in {"node", "way", "relation"} or element_id is None:
        return None

    amenity = tags.get("amenity")
    if amenity in {"hospital", "school"}:
        category = amenity
    elif amenity == "mosque" or (
        amenity == "place_of_worship"
        and str(tags.get("religion", "")).lower() == "muslim"
    ):
        category = "mosque"
    elif amenity == "place_of_worship":
        category = "religious_site"
    else:
        if tags.get("natural") == "water":
            category = "water"
        elif tags.get("waterway") == "river":
            category = "river"
        else:
            return None

    coordinates = element.get("geometry") or []
    if not isinstance(coordinates, list):
        return None
    if category in {"mosque", "religious_site"} and element_type != "node":
        center = element.get("center") or {}
        latitude, longitude = center.get("lat"), center.get("lon")
        geometry = (
            {"type": "Point", "coordinates": [longitude, latitude]}
            if _valid_point(longitude, latitude)
            else None
        )
    elif element_type == "node":
        latitude, longitude = element.get("lat"), element.get("lon")
        geometry = (
            {"type": "Point", "coordinates": [longitude, latitude]}
            if _valid_point(longitude, latitude)
            else None
        )
    elif len(coordinates) >= 2:
        if any(not isinstance(point, dict) for point in coordinates):
            geometry = None
        else:
            line = [[point.get("lon"), point.get("lat")] for point in coordinates]
            if any(not _valid_point(lon, lat) for lon, lat in line):
                geometry = None
            elif (
                category == "water"
                and len(line) >= 4
                and line[0] == line[-1]
            ):
                geometry = {"type": "Polygon", "coordinates": [line]}
            else:
                geometry = {"type": "LineString", "coordinates": line}
    else:
        center = element.get("center") or {}
        latitude, longitude = center.get("lat"), center.get("lon")
        geometry = (
            {"type": "Point", "coordinates": [longitude, latitude]}
            if _valid_point(longitude, latitude)
            else None
        )

    if geometry is None:
        return None

    return {
        "type": "Feature",
        "id": f"osm-{element_type}-{element_id}",
        "geometry": geometry,
        "properties": {
            "name": tags.get("name") or f"Unnamed {category}",
            "category": category,
            "osm_type": element_type,
            "osm_id": element_id,
            "tags": tags,
        },
    }


def _valid_point(longitude, latitude) -> bool:
    return (
        isinstance(longitude, (int, float))
        and isinstance(latitude, (int, float))
        and math.isfinite(longitude)
        and math.isfinite(latitude)
        and -180 <= longitude <= 180
        and -90 <= latitude <= 90
    )


def _response(
    features: list[dict],
    data_source: Literal["live_osm_api", "cached_osm"],
    cached: bool,
    fetched_at: str,
) -> dict:
    return {
        "type": "FeatureCollection",
        "features": features,
        "data_source": data_source,
        "cached": cached,
        "fetched_at": fetched_at,
        "bbox": {
            "south": SOUTH,
            "west": WEST,
            "north": NORTH,
            "east": EAST,
        },
        "attribution": OSM_ATTRIBUTION,
    }


def _redis_client():
    url = os.environ.get("REDIS_URL")
    if not url:
        return None
    return redis.Redis.from_url(
        url, decode_responses=True, socket_connect_timeout=1, socket_timeout=1
    )


def _cached_redis_response() -> dict | None:
    client = _redis_client()
    if client is None:
        return None
    try:
        cached = client.get(OSM_CACHE_KEY)
        if not cached:
            return None
        data = json.loads(cached)
        return _response(
            data["features"], "cached_osm", True, data["fetched_at"]
        )
    except (RedisError, ValueError, KeyError, TypeError):
        logger.warning("Unable to read the cached OSM response", exc_info=True)
        return None


def _database_osm_fallback() -> dict | None:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        return None
    try:
        with psycopg.connect(database_url, connect_timeout=2) as connection:
            rows = connection.execute(
                """
                SELECT id, category, name, source, properties,
                       ST_AsGeoJSON(geom), created_at
                FROM gis_features
                WHERE source = 'openstreetmap'
                  AND is_simulation IS FALSE
                  AND geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326)
                ORDER BY category, name
                LIMIT 2000
                """,
                (WEST, SOUTH, EAST, NORTH),
            ).fetchall()
    except (psycopg.Error, KeyError, OSError):
        logger.warning("Unable to read seeded OSM fallback data", exc_info=True)
        return None

    if not rows:
        return None
    features = [
        {
            "type": "Feature",
            "id": row[0],
            "geometry": json.loads(row[5]),
            "properties": {
                **(row[4] or {}),
                "name": row[2],
                "category": row[1],
                "source": row[3],
            },
        }
        for row in rows
    ]
    return _response(
        features,
        "cached_osm",
        True,
        max(row[6].isoformat() for row in rows),
    )


async def get_live_osm() -> dict:
    cached = _cached_redis_response()
    if cached:
        return cached

    now = datetime.now(timezone.utc).isoformat()
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
            result = await client.post(
                os.environ.get(
                    "OVERPASS_URL",
                    "https://overpass-api.de/api/interpreter",
                ),
                data={"data": _overpass_query()},
                headers={
                    "Accept": "application/json",
                    "User-Agent": "ShivamoggaEventSafety/0.1 local-demo",
                },
            )
            result.raise_for_status()
            payload = result.json()
        if not isinstance(payload, dict) or not isinstance(
            payload.get("elements"), list
        ):
            raise ValueError("Overpass response has no elements array")
        features = [
            feature
            for element in payload["elements"]
            if (feature := _feature_from_osm(element)) is not None
        ]
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as error:
        logger.warning("Live Overpass request failed: %s", error)
        fallback = _database_osm_fallback() or _cached_redis_response()
        if fallback:
            return fallback
        raise HTTPException(
            status_code=503,
            detail=(
                "OpenStreetMap is unavailable and no cached GIS data exists. "
                "Retry when connectivity is restored."
            ),
        ) from error

    data = _response(features, "live_osm_api", False, now)
    cache = _redis_client()
    if cache is not None:
        try:
            cache.setex(
                OSM_CACHE_KEY,
                int(os.environ.get("OSM_CACHE_TTL_SECONDS", OSM_CACHE_TTL)),
                json.dumps({"features": features, "fetched_at": now}),
            )
        except (RedisError, ValueError):
            logger.warning("Unable to cache the live OSM response", exc_info=True)
    return data


class Coordinate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lat: Annotated[float, Field(ge=-90, le=90)]
    lon: Annotated[float, Field(ge=-180, le=180)]

    @model_validator(mode="after")
    def within_service_area(self):
        if not (SOUTH <= self.lat <= NORTH and WEST <= self.lon <= EAST):
            raise ValueError("Coordinates must be within the Shivamogga service area")
        return self


class RouteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: Coordinate
    end: Coordinate
    stops: list[Coordinate] = Field(default_factory=list, max_length=5)

    @model_validator(mode="after")
    def distinct_route_points(self):
        points = [self.start, *self.stops, self.end]
        if any(first == second for first, second in zip(points, points[1:])):
            raise ValueError("Start, destination, and stops must be different points")
        return self


async def fetch_snapped_route(request: RouteRequest) -> dict:
    coordinates = [request.start, *request.stops, request.end]
    coordinate_path = ";".join(
        f"{point.lon:.6f},{point.lat:.6f}" for point in coordinates
    )
    base_url = os.environ.get(
        "OSRM_URL", "https://router.project-osrm.org/route/v1"
    ).rstrip("/")
    route_url = f"{base_url}/driving/{coordinate_path}"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            result = await client.get(
                route_url,
                params={"overview": "full", "geometries": "geojson", "steps": "true"},
                headers={
                    "Accept": "application/json",
                    "User-Agent": "ShivamoggaEventSafety/0.1 local-demo",
                },
            )
            result.raise_for_status()
            payload = result.json()
        if not isinstance(payload, dict):
            raise ValueError("Routing service returned an invalid response")
        routes = payload.get("routes")
        if payload.get("code") != "Ok" or not routes:
            raise ValueError("Routing service did not return a drivable route")
        route = routes[0]
        if not isinstance(route, dict):
            raise ValueError("Routing service returned invalid route data")
        geometry = route.get("geometry")
        distance_m = route.get("distance")
        duration_s = route.get("duration")
        legs = route.get("legs", [])
        if (
            not isinstance(geometry, dict)
            or geometry.get("type") != "LineString"
            or len(geometry.get("coordinates", [])) < 2
            or not isinstance(legs, list)
            or not isinstance(distance_m, (int, float))
            or not isinstance(duration_s, (int, float))
            or not math.isfinite(distance_m)
            or not math.isfinite(duration_s)
            or distance_m <= 0
            or duration_s <= 0
        ):
            raise ValueError("Routing service returned invalid route geometry")
        step_names = list(
            dict.fromkeys(
                step["name"].strip()
                for leg in legs
                if isinstance(leg, dict) and isinstance(leg.get("steps", []), list)
                for step in leg.get("steps", [])
                if isinstance(step, dict)
                and isinstance(step.get("name"), str)
                and step["name"].strip()
            )
        )
        return {
            "geometry": geometry,
            "distance_m": distance_m,
            "duration_s": duration_s,
            "step_names": step_names,
            "data_source": "osrm",
            "sensitive_zone_check": check_sensitive_zones(geometry),
        }
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
        logger.warning("Live OSRM route request failed: %s", error)
        raise HTTPException(
            status_code=502,
            detail=(
                "Street routing is unavailable. No straight-line route was "
                "substituted; retry when routing connectivity is restored."
            ),
        ) from error


@router.get("/live-osm")
async def live_osm():
    return await get_live_osm()


@router.post("/snap-route")
async def snap_route(request: RouteRequest):
    return await fetch_snapped_route(request)
