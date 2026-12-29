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


def _format_maneuver(step: dict) -> dict | None:
    maneuver = step.get("maneuver") or {}
    m_type = str(maneuver.get("type") or "").strip()
    modifier = str(maneuver.get("modifier") or "").strip()
    road = str(step.get("name") or "").strip() or str(step.get("ref") or "").strip()
    distance_m = step.get("distance") or 0
    duration_s = step.get("duration") or 0
    loc = maneuver.get("location")
    if not isinstance(loc, list) or len(loc) < 2:
        return None

    road_label = f" onto {road}" if road else ""
    if m_type == "depart":
        text = f"Start{f' on {road}' if road else ''}"
    elif m_type == "arrive":
        text = f"Arrive at {road or 'destination'}"
    elif m_type in ("roundabout", "rotary"):
        exit_num = maneuver.get("exit")
        exit_txt = f" (exit {exit_num})" if exit_num else ""
        text = f"Enter roundabout{exit_txt}{road_label}"
    elif m_type == "turn" and modifier:
        text = f"Turn {modifier}{road_label}"
    elif m_type == "continue" and modifier:
        text = f"Continue {modifier}{road_label}"
    elif m_type == "merge":
        text = f"Merge {modifier}{road_label}".strip()
    elif m_type == "fork" and modifier:
        text = f"Keep {modifier}{road_label}"
    elif m_type == "new name":
        text = f"Continue{road_label}" if road else "Continue straight"
    else:
        verb = m_type.replace("_", " ").title() or "Continue"
        text = f"{verb}{f' {modifier}' if modifier else ''}{road_label}".strip()

    return {
        "instruction": text,
        "type": m_type,
        "modifier": modifier,
        "road_name": road,
        "distance_m": round(float(distance_m), 1),
        "duration_s": round(float(duration_s), 1),
        "lat": float(loc[1]),
        "lon": float(loc[0]),
    }


def _parse_osrm_route(route: dict, include_steps: bool = True) -> dict | None:
    if not isinstance(route, dict):
        return None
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
        return None

    step_names = []
    maneuvers = []
    for leg in legs:
        if not isinstance(leg, dict) or not isinstance(leg.get("steps"), list):
            continue
        for step in leg["steps"]:
            if not isinstance(step, dict):
                continue
            name = step.get("name")
            if isinstance(name, str) and name.strip() and name.strip() not in step_names:
                step_names.append(name.strip())
            if include_steps:
                parsed = _format_maneuver(step)
                if parsed:
                    maneuvers.append(parsed)

    return {
        "geometry": geometry,
        "distance_m": float(distance_m),
        "duration_s": float(duration_s),
        "step_names": step_names,
        "steps": maneuvers,
        "summary": " → ".join(step_names[:3]) if step_names else "City road corridor",
        "data_source": "osrm",
    }


async def fetch_route_options(request: RouteRequest, alternatives: bool = True) -> list[dict]:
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
                params={
                    "overview": "full",
                    "geometries": "geojson",
                    "steps": "true",
                    "alternatives": "true" if alternatives and not request.stops else "false",
                },
                headers={
                    "Accept": "application/json",
                    "User-Agent": "UtsavShivamogga/1.0 real-navigation",
                },
            )
            result.raise_for_status()
            payload = result.json()
        if not isinstance(payload, dict) or payload.get("code") != "Ok" or not payload.get("routes"):
            raise ValueError("Routing service did not return a drivable route")
        parsed_routes = []
        for idx, raw_route in enumerate(payload["routes"][:3]):
            parsed = _parse_osrm_route(raw_route, include_steps=True)
            if parsed:
                parsed["id"] = f"route-{idx}"
                parsed["label"] = "Fastest Route" if idx == 0 else f"Alternative {idx}"
                parsed_routes.append(parsed)
        if not parsed_routes:
            raise ValueError("Routing service returned invalid route geometry")
        return parsed_routes
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
        logger.warning("Live OSRM route request failed: %s", error)
        raise HTTPException(
            status_code=502,
            detail=(
                "Street routing is unavailable. No straight-line route was "
                "substituted; retry when routing connectivity is restored."
            ),
        ) from error


async def fetch_snapped_route(request: RouteRequest) -> dict:
    options = await fetch_route_options(request, alternatives=False)
    route = options[0]
    route["sensitive_zone_check"] = check_sensitive_zones(route["geometry"])
    return route


@router.get("/live-osm")
async def live_osm():
    return await get_live_osm()


@router.post("/snap-route")
async def snap_route(request: RouteRequest):
    return await fetch_snapped_route(request)


@router.post("/directions")
async def get_directions(request: RouteRequest):
    """Return up to 3 real OSRM driving routes with turn-by-turn maneuvers & ETA."""
    options = await fetch_route_options(request, alternatives=True)
    for opt in options:
        opt["sensitive_zone_check"] = check_sensitive_zones(opt["geometry"])
    return {
        "routes": options,
        "provider": "osrm",
        "traffic_mode": "live_tomtom" if os.environ.get("TOMTOM_API_KEY", "").strip() else "operational_incidents",
    }


@router.get("/geocode")
async def geocode_place(q: str):
    """Real place search combining local PostGIS OSM/pandals/ghats + live OpenStreetMap Nominatim."""
    query = q.strip()
    if len(query) < 2:
        return {"results": []}

    results = []
    seen_keys = set()

    # 1. Instant local PostGIS search (pandals, immersion points, real seeded OSM features)
    db_url = os.environ.get("DATABASE_URL")
    if db_url:
        pattern = f"%{query}%"
        try:
            with psycopg.connect(db_url, connect_timeout=2) as conn:
                for row in conn.execute(
                    """
                    SELECT id, official_number || ' · ' || name, address, ST_Y(geom), ST_X(geom), 'pandal'
                    FROM pandals
                    WHERE is_simulation IS FALSE AND (name ILIKE %s OR official_number ILIKE %s OR address ILIKE %s)
                    LIMIT 4
                    """,
                    (pattern, pattern, pattern),
                ).fetchall():
                    key = (round(row[3], 4), round(row[4], 4))
                    if key not in seen_keys:
                        seen_keys.add(key)
                        results.append({"id": row[0], "name": row[1], "display_name": row[2] or "Shivamogga Pandal", "lat": row[3], "lon": row[4], "type": row[5]})
                for row in conn.execute(
                    """
                    SELECT id, name, water_body, lat, lon, 'immersion_point'
                    FROM immersion_points WHERE name ILIKE %s OR water_body ILIKE %s LIMIT 3
                    """,
                    (pattern, pattern),
                ).fetchall():
                    key = (round(row[3], 4), round(row[4], 4))
                    if key not in seen_keys:
                        seen_keys.add(key)
                        results.append({"id": row[0], "name": row[1], "display_name": row[2], "lat": row[3], "lon": row[4], "type": row[5]})
                for row in conn.execute(
                    """
                    SELECT id, name, category, ST_Y(geom), ST_X(geom), category
                    FROM gis_features
                    WHERE is_simulation IS FALSE AND name ILIKE %s AND name NOT LIKE 'Unnamed%%'
                    LIMIT 5
                    """,
                    (pattern,),
                ).fetchall():
                    key = (round(row[3], 4), round(row[4], 4))
                    if key not in seen_keys:
                        seen_keys.add(key)
                        results.append({"id": row[0], "name": row[1], "display_name": f"{row[2].replace('_', ' ').title()} · Shivamogga", "lat": row[3], "lon": row[4], "type": row[5]})
        except psycopg.Error:
            pass

    # 2. Live OpenStreetMap Nominatim search scoped near Shivamogga
    cache_key = f"gis:geocode:v2:{query.lower()}"
    cache = _redis_client()
    nom_items = None
    if cache is not None:
        try:
            cached = cache.get(cache_key)
            if cached:
                nom_items = json.loads(cached)
        except RedisError:
            pass

    if nom_items is None:
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:
                resp = await client.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={
                        "q": query if ("shivamogga" in query.lower() or "shimoga" in query.lower()) else f"{query}, Shivamogga",
                        "format": "jsonv2",
                        "limit": 6,
                        "viewbox": f"{WEST - 0.08},{NORTH + 0.08},{EAST + 0.08},{SOUTH - 0.08}",
                        "countrycodes": "in",
                    },
                    headers={
                        "Accept": "application/json",
                        "User-Agent": "UtsavShivamogga/1.0 (civic-event-navigation)",
                    },
                )
                resp.raise_for_status()
                raw = resp.json()
            nom_items = []
            for item in raw if isinstance(raw, list) else []:
                try:
                    lat = float(item["lat"])
                    lon = float(item["lon"])
                except (KeyError, ValueError, TypeError):
                    continue
                if not (SOUTH <= lat <= NORTH and WEST <= lon <= EAST):
                    continue
                nom_items.append(
                    {
                        "id": str(item.get("place_id", f"{lat}-{lon}")),
                        "name": item.get("name") or item.get("display_name", "").split(",")[0],
                        "display_name": item.get("display_name", ""),
                        "lat": lat,
                        "lon": lon,
                        "type": item.get("type", "place"),
                    }
                )
            if cache is not None and nom_items:
                try:
                    cache.setex(cache_key, 3600, json.dumps(nom_items))
                except RedisError:
                    pass
        except (httpx.HTTPError, ValueError) as error:
            logger.warning("Nominatim geocoding failed: %s", error)
            nom_items = []

    for item in nom_items:
        key = (round(item["lat"], 4), round(item["lon"], 4))
        if key not in seen_keys:
            seen_keys.add(key)
            results.append(item)

    return {"results": results[:10], "cached": False}


@router.get("/traffic-config")
def traffic_config():
    """Report real traffic tile availability and active operational road blocks."""
    has_tomtom = bool(os.environ.get("TOMTOM_API_KEY", "").strip())
    return {
        "live_flow_enabled": has_tomtom,
        "provider": "tomtom" if has_tomtom else "postgis_operational",
        "tile_url_template": "/api/gis/traffic-tiles/{z}/{x}/{y}.png" if has_tomtom else None,
        "note": (
            "Real-time TomTom vehicle flow tiles active."
            if has_tomtom
            else "No commercial traffic-flow API key configured; showing live PostGIS road closures, barricades, traffic grievances, and overlapping procession corridors."
        ),
    }


@router.get("/traffic-tiles/{z}/{x}/{y}.png")
async def proxy_traffic_tile(z: int, x: int, y: int):
    api_key = os.environ.get("TOMTOM_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(status_code=404, detail="TOMTOM_API_KEY is not configured.")
    from fastapi.responses import Response
    url = f"https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png"
    async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:
        resp = await client.get(url, params={"key": api_key})
        resp.raise_for_status()
        return Response(content=resp.content, media_type="image/png", headers={"Cache-Control": "public, max-age=60"})
