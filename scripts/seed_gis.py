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
        features.append(
            {
                "id": f"osm-{element['type']}-{element['id']}",
                "category": category,
                "name": tags.get("name") or f"Unnamed {category}",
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


def seed_demo_hazard() -> None:
    properties = {
        "status": "demonstration",
        "note": "Synthetic sample only; not a verified MESCOM report.",
    }
    with psycopg.connect(DATABASE_URL) as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO gis_features
                    (id, category, name, source, geom, properties)
                VALUES
                    ('sample-mescom-wire-001', 'wire_hazard',
                     'Demonstration wire hazard', 'sample',
                     ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s)
                ON CONFLICT (id) DO UPDATE SET
                    properties = EXCLUDED.properties
                """,
                (
                    CITY_LONGITUDE,
                    CITY_LATITUDE,
                    Jsonb(properties),
                ),
            )
        connection.commit()


def main() -> None:
    hospitals = fetch_osm_features("hospital", "hospital")
    police = fetch_osm_features("police_station", "police")
    save_features(hospitals + police)
    seed_demo_hazard()
    print(
        json.dumps(
            {
                "hospitals": len(hospitals),
                "police_stations": len(police),
                "demo_hazards": 1,
            }
        )
    )


if __name__ == "__main__":
    main()
