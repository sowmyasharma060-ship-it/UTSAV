import json
import os

import psycopg
import requests
from psycopg.types.json import Jsonb

DATABASE_URL = os.environ["DATABASE_URL"]
OVERPASS_URL = os.environ.get(
    "OVERPASS_URL", "https://overpass-api.de/api/interpreter"
)
CITY_LATITUDE = 13.9299
CITY_LONGITUDE = 75.5681
SEARCH_RADIUS_METERS = 20_000


def fetch_osm_features(category: str, amenity: str) -> list[dict]:
    query = (
        "[out:json];"
        f'nwr(around:{SEARCH_RADIUS_METERS},{CITY_LATITUDE},{CITY_LONGITUDE})'
        f'["amenity"="{amenity}"];'
        "out center tags;"
    )
    response = requests.get(OVERPASS_URL, params={"data": query}, timeout=90)
    response.raise_for_status()
    elements = response.json()["elements"]
    features = []
    for element in elements:
        center = element.get("center", element)
        latitude = center.get("lat")
        longitude = center.get("lon")
        if latitude is None or longitude is None:
            continue
        tags = element.get("tags", {})
        feature_category = category
        if (
            amenity == "place_of_worship"
            and str(tags.get("religion", "")).lower() == "muslim"
        ):
            feature_category = "mosque"
        features.append(
            {
                "id": f"osm-{element['type']}-{element['id']}",
                "category": feature_category,
                "name": tags.get("name") or f"Unnamed {feature_category}",
                "latitude": latitude,
                "longitude": longitude,
                "properties": tags,
            }
        )
    return features


def save_features(features: list[dict]) -> None:
    with psycopg.connect(DATABASE_URL) as connection:
        with connection.cursor() as cursor:
            for feature in features:
                cursor.execute(
                    """
                    INSERT INTO gis_features
                        (id, category, name, source, geom, properties)
                    VALUES
                        (%s, %s, %s, 'openstreetmap',
                         ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s)
                    ON CONFLICT (id) DO UPDATE SET
                        category = EXCLUDED.category,
                        name = EXCLUDED.name,
                        geom = EXCLUDED.geom,
                        properties = EXCLUDED.properties
                    """,
                    (
                        feature["id"],
                        feature["category"],
                        feature["name"],
                        feature["longitude"],
                        feature["latitude"],
                        Jsonb(feature["properties"]),
                    ),
                )
        connection.commit()


def main() -> None:
    hospitals = fetch_osm_features("hospital", "hospital")
    police = fetch_osm_features("police_station", "police")
    mosques = fetch_osm_features("mosque", "mosque")
    religious_sites = fetch_osm_features("religious_site", "place_of_worship")
    features_by_id = {
        feature["id"]: feature
        for feature in hospitals + police + mosques + religious_sites
    }
    save_features(list(features_by_id.values()))
    print(
        json.dumps(
            {
                "hospitals": len(hospitals),
                "police_stations": len(police),
                "mosques": len(mosques),
                "sensitive_religious_sites": len(religious_sites),
                "synthetic_hazards": 0,
            }
        )
    )


if __name__ == "__main__":
    main()
