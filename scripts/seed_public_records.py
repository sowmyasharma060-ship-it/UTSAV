"""Idempotently load attributed Shivamogga public-record festival data (2024–2026)
into PostgreSQL `public_reference_records`.

All map geometries use exact OpenStreetMap node/way coordinates snapped to real roads
via the public OSRM driving endpoint. Stops without a unique OSM coordinate are preserved
in text metadata only (no invented pins).
"""

import json
import os
import urllib.request
from psycopg.types.json import Jsonb
import psycopg

OSRM_BASE = "https://router.project-osrm.org/route/v1/driving"


def osrm_snap(waypoints: list[tuple[float, float]]) -> tuple[dict | None, float | None]:
    """waypoints: list of (lat, lon). Returns (GeoJSON LineString, distance_m)."""
    coords = ";".join(f"{lon:.6f},{lat:.6f}" for lat, lon in waypoints)
    url = f"{OSRM_BASE}/{coords}?overview=full&geometries=geojson"
    req = urllib.request.Request(url, headers={"User-Agent": "UtsavShivamoggaHackathon/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.loads(r.read().decode())
        routes = data.get("routes") or []
        if not routes:
            return None, None
        return routes[0]["geometry"], float(routes[0]["distance"])
    except Exception as exc:
        print(f"WARN: OSRM snap failed ({exc}); saving metadata without geometry.")
        return None, None


# Exact OpenStreetMap coordinates verified via Overpass/Nominatim for Shivamogga City
OSM_WAYPOINTS_2025 = [
    ("Kote Bheemeshwara Temple (OSM node/3640462806)", 13.926930, 75.582869),
    ("Ramanna Shreshtri Park / Ganesha Temple (OSM node/1813619760)", 13.923979, 75.578241),
    ("Gandhi Bazar Road (OSM way/168429100)", 13.926887, 75.576628),
    ("A.A. Circle / Ameer Ahmad Circle (OSM node/3640320222)", 13.929527, 75.574275),
    ("Nehru Road (OSM way/167745585)", 13.931648, 75.573584),
    ("Gopi Circle (OSM node/1799357606)", 13.933720, 75.572934),
    ("Durgi Gudi (OSM node/1813612943)", 13.935007, 75.571122),
    ("Mahaveera Circle (OSM way/359289146)", 13.936220, 75.576157),
    ("DVS College / Circle (OSM way/163201810)", 13.933478, 75.577725),
    ("Kote Road (OSM way/359290946)", 13.928095, 75.582650),
    ("Tunga River — Kote Bank (OSM way/146628063)", 13.925323, 75.582609),
]

OSM_WAYPOINTS_2024 = [
    ("Gandhi Bazar Road (OSM way/168429100)", 13.926887, 75.576628),
    ("A.A. Circle / Ameer Ahmad Circle (OSM node/3640320222)", 13.929527, 75.574275),
    ("Nehru Road (OSM way/167745585)", 13.931648, 75.573584),
    ("Jail Road (OSM way/94691989)", 13.940513, 75.568707),
    ("Mahaveera Circle (OSM way/359289146)", 13.936220, 75.576157),
    ("B.H. Road (OSM way/54731504)", 13.929885, 75.571210),
]


def main():
    db_url = os.environ["DATABASE_URL"]
    geom_2025, dist_2025 = osrm_snap([(lat, lon) for _, lat, lon in OSM_WAYPOINTS_2025])
    geom_2024, dist_2024 = osrm_snap([(lat, lon) for _, lat, lon in OSM_WAYPOINTS_2024])
    print(f"2025 corridor snapped: {bool(geom_2025)}, distance_m={round(dist_2025 or 0)}")
    print(f"2024 corridor snapped: {bool(geom_2024)}, distance_m={round(dist_2024 or 0)}")

    records = [
        (
            "pub-corridor-2025",
            "corridor",
            2025,
            "Hindu Mahasabha Ganapati — Logged Procession Corridor (Sep 2025)",
            "Starts at Kote Bheemeshwara Temple and concludes with immersion at the Tunga River.",
            "The Hindu & Sept 2025 Police Traffic Plan",
            "September 2025",
            "Road-snapped between uniquely matched OSM junctions; NMP Main Road and S.N. Circle are listed in text (no unique OSM pin).",
            {
                "start_point": "Kote Bheemeshwara Temple",
                "end_point": "Tunga River",
                "published_stops": [
                    "Kote Bheemeshwara Temple",
                    "NMP Main Road",
                    "Ramanna Shreshtri Park",
                    "Gandhi Bazar Road",
                    "S.N. Circle",
                    "A.A. Circle",
                    "Nehru Road",
                    "Gopi Circle",
                    "Durgi Gudi",
                    "Mahaveera Circle",
                    "DVS Circle",
                    "Kote Road",
                    "Tunga River",
                ],
                "unpinned_stops": ["NMP Main Road", "S.N. Circle"],
                "distance_m": round(dist_2025) if dist_2025 else None,
                "color": "#4f46e5",
            },
            geom_2025,
        ),
        (
            "pub-corridor-2024",
            "corridor",
            2024,
            "Hindu Mahasabha Ganapati — Core Stretch (Sep 2024)",
            "Recorded stretch through Gandhi Bazaar, A.A. Circle, Nehru Circle, Jail Road, Mahaveer Circle, and B.H. Road.",
            "The Hindu",
            "September 2024",
            "Road-snapped between uniquely matched OSM junctions for historical comparison.",
            {
                "published_stops": [
                    "Gandhi Bazaar",
                    "A.A. Circle",
                    "Nehru Circle",
                    "Jail Road",
                    "Mahaveer Circle",
                    "B.H. Road",
                ],
                "distance_m": round(dist_2024) if dist_2024 else None,
                "color": "#475569",
            },
            geom_2024,
        ),
        (
            "pub-checkpoint-2026",
            "checkpoint",
            2026,
            "Sunni Jamia Masjid Passing Checkpoint (Gandhi Bazaar)",
            "Main procession noted passing Sunni Jamia Masjid in Gandhi Bazaar around 5:30 pm under tight crowd-movement controls.",
            "Times of India",
            "September 2026",
            "Text checkpoint only — no unique OSM coordinate matched for Sunni Jamia Masjid.",
            {
                "location_label": "Sunni Jamia Masjid, Gandhi Bazaar",
                "approx_time": "17:30 IST (5:30 pm)",
                "control_note": "Tight crowd-movement controls",
            },
            None,
        ),
        (
            "pub-closure-2025",
            "road_closure_advisory",
            2025,
            "2025 Immersion Traffic Order — Closures, No-Parking & Diversions",
            "Parking banned along the procession corridor; Kote Road and Old Barline Road closed; buses and heavy vehicles diverted onto bypass routes.",
            "Sept 2025 Police Traffic Plan",
            "September 2025",
            "Historical traffic advisory — kept separate from live active road_restrictions.",
            {
                "closed_roads": ["Kote Road", "Old Barline Road"],
                "parking_ban": "Entire procession corridor",
                "diversions": "Buses and heavy vehicles diverted onto bypass routes",
            },
            None,
        ),
        (
            "pub-immersion-wards-2025",
            "ward_immersion",
            2025,
            "City Corporation Mobile Immersion Tankers & HDPE Drums (Aug 2025)",
            "Alongside river immersion, Shivamogga City Corporation contracted mobile immersion tankers and 200-litre HDPE drums for home idols across Zone Office-02 wards.",
            "Shivamogga City Corporation",
            "August 2025",
            "Public municipal tender/advisory record — exact tanker parking spots change daily.",
            {
                "zone_office": "Zone Office-02",
                "wards": ["6", "12", "13", "17", "21", "22", "23", "24", "25", "26"],
                "equipment": ["Mobile immersion tankers", "200-litre HDPE drums"],
                "target": "Home idols (eco-friendly immersion)",
            },
            None,
        ),
        (
            "pub-security-2024",
            "security_deployment",
            2024,
            "Security Deployment Benchmark — Sep 2024",
            "Approximately 3,500 police personnel deployed alongside RAF, QRT, DAR, KSRP platoons, 5 drones, and 100 videographers.",
            "Public Police & Press Reports",
            "September 2024",
            "Historical deployment scale benchmark (read-only reference).",
            {
                "personnel_approx": 3500,
                "units": ["RAF", "QRT", "DAR", "KSRP platoons"],
                "drones": 5,
                "videographers": 100,
            },
            None,
        ),
        (
            "pub-security-2026",
            "security_deployment",
            2026,
            "Security Deployment Benchmark — Sep 2026",
            "Over 3,000 police personnel deployed for the September 2026 immersion procession.",
            "Public Press Reports",
            "September 2026",
            "Historical deployment scale benchmark (read-only reference).",
            {
                "personnel_min": 3000,
            },
            None,
        ),
    ]

    with psycopg.connect(db_url) as conn:
        for rec in records:
            conn.execute(
                """
                INSERT INTO public_reference_records (
                    id, record_type, festival_year, title, summary,
                    source_name, source_date, verification_note, details, geometry_geojson
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                    record_type = EXCLUDED.record_type,
                    festival_year = EXCLUDED.festival_year,
                    title = EXCLUDED.title,
                    summary = EXCLUDED.summary,
                    source_name = EXCLUDED.source_name,
                    source_date = EXCLUDED.source_date,
                    verification_note = EXCLUDED.verification_note,
                    details = EXCLUDED.details,
                    geometry_geojson = EXCLUDED.geometry_geojson
                """,
                (
                    rec[0], rec[1], rec[2], rec[3], rec[4], rec[5], rec[6], rec[7],
                    Jsonb(rec[8]), Jsonb(rec[9]) if rec[9] else None,
                ),
            )
        conn.commit()
    print(f"Upserted {len(records)} public reference records.")


if __name__ == "__main__":
    main()
