"""Scan real Shivamogga OpenStreetMap sensitive / red-zone areas:
hospitals, nursing homes, clinics, schools, colleges, courts, mosques & places of worship.
Saves directly into PostGIS `gis_features` with source='openstreetmap'.
"""

import json
import os
import psycopg
import requests
from psycopg.types.json import Jsonb

DATABASE_URL = os.environ["DATABASE_URL"]
OVERPASS_URLS = [
    os.environ.get("OVERPASS_URL", "https://overpass-api.de/api/interpreter"),
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
HEADERS = {
    "Accept": "application/json",
    "User-Agent": "UtsavShivamogga/1.0 (sensitive-red-zone-scanner)",
}
# Focused Shivamogga city + surrounding belt (same bbox as gis.py)
SOUTH, WEST, NORTH, EAST = 13.88, 75.52, 13.98, 75.63
BBOX = f"{SOUTH},{WEST},{NORTH},{EAST}"

QUERY = f"""[out:json][timeout:60];(
  nwr["amenity"~"^(hospital|clinic|nursing_home|doctors|school|college|university|courthouse|place_of_worship|mosque)$"]({BBOX});
  nwr["healthcare"~"^(hospital|clinic|nursing_home|centre|doctor)$"]({BBOX});
);out center tags;"""


def classify_red_zone(tags: dict) -> tuple[str | None, int]:
    amenity = str(tags.get("amenity", "")).lower()
    healthcare = str(tags.get("healthcare", "")).lower()
    religion = str(tags.get("religion", "")).lower()
    name_l = str(tags.get("name", "")).lower()

    if amenity == "nursing_home" or healthcare == "nursing_home" or "nursing" in name_l:
        return "nursing_home", 120
    if amenity == "hospital" or healthcare == "hospital":
        return "hospital", 150
    if amenity in ("clinic", "doctors") or healthcare in ("clinic", "centre", "doctor"):
        return "clinic", 100
    if amenity == "mosque" or (amenity == "place_of_worship" and religion == "muslim"):
        return "mosque", 120
    if amenity == "place_of_worship":
        return "religious_site", 100
    if amenity == "courthouse":
        return "courthouse", 100
    if amenity in ("school", "college", "university"):
        return "school", 75
    return None, 0


def main() -> None:
    elements = None
    last_err = None
    for url in OVERPASS_URLS:
        try:
            resp = requests.post(url, data={"data": QUERY}, headers=HEADERS, timeout=90)
            resp.raise_for_status()
            elements = resp.json()["elements"]
            break
        except Exception as err:
            last_err = err
            print(f"Mirror failed ({url}): {err}")
    if elements is None:
        raise RuntimeError(f"All Overpass mirrors failed: {last_err}")

    features = {}
    counts = {}
    for el in elements:
        tags = el.get("tags") or {}
        cat, buffer_m = classify_red_zone(tags)
        if not cat:
            continue
        center = el.get("center", el)
        lat = center.get("lat")
        lon = center.get("lon")
        if lat is None or lon is None:
            continue
        fid = f"osm-{el['type']}-{el['id']}"
        props = {**tags, "red_zone_buffer_m": buffer_m, "is_red_zone": True}
        features[fid] = (
            fid,
            cat,
            tags.get("name") or f"Unnamed {cat.replace('_', ' ')}",
            lon,
            lat,
            props,
        )
        counts[cat] = counts.get(cat, 0) + 1

    with psycopg.connect(DATABASE_URL) as conn:
        for fid, cat, name, lon, lat, props in features.values():
            conn.execute(
                """
                INSERT INTO gis_features (id, category, name, source, geom, properties, is_simulation)
                VALUES (%s, %s, %s, 'openstreetmap', ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, FALSE)
                ON CONFLICT (id) DO UPDATE SET
                    category = EXCLUDED.category,
                    name = EXCLUDED.name,
                    geom = EXCLUDED.geom,
                    properties = EXCLUDED.properties
                """,
                (fid, cat, name, lon, lat, Jsonb(props)),
            )
        conn.commit()

    print(json.dumps({"total_red_zones_scanned": len(features), "by_category": counts}, indent=2))


if __name__ == "__main__":
    main()
