"""Idempotent realistic Shivamogga Ganapathi festival sample data seeder."""

import json
import os
import uuid
from datetime import date, datetime, timedelta, timezone

import psycopg
from psycopg.types.json import Jsonb

from auth import hash_password

DEMO_PANDALS = [
    {
        "id": "demo-pdl-001",
        "official_number": "SMG-SMGT-9001",
        "station_code": "SMGT",
        "name": "Gandhi Bazaar Maha Ganapathi",
        "committee_name": "Gandhi Bazaar Mitra Mandali",
        "organiser_name": "Ramesh Kulkarni",
        "organiser_phone": "9845000202",
        "address": "Gandhi Bazaar Main Road, Shivamogga",
        "event_timings": "06:30 AM – 10:00 PM",
        "category": "A",
        "category_suggested": "A",
        "expected_crowd": 14500,
        "past_incidents_count": 2,
        "past_fights_notes": "Heavy footfall near junction; extra barricading advised.",
        "historical_troops_needed": 18,
        "land_type": "Public_Road",
        "is_disputed": False,
        "landowner_noc_uploaded": True,
        "wave": "day_11",
        "has_dj": True,
        "lat": 13.9308,
        "lon": 75.5688,
        "app_status": "approved",
        "verification_status": "verified",
        "verified_lat": 13.93084,
        "verified_lon": 75.56878,
        "verification_notes": "On-site GPS matches submitted pin within 5 m.",
        "clearances": {
            "police": "approved",
            "electricity_mescom": "approved",
            "fire": "approved",
            "municipal": "approved",
        },
        "owner_user_id": "usr-organiser-demo",
    },
    {
        "id": "demo-pdl-002",
        "official_number": "SMG-KOTE-9002",
        "station_code": "KOTE",
        "name": "Kote Road Sri Vinayaka Samithi",
        "committee_name": "Kote Yuvaka Sangha",
        "organiser_name": "Suresh Rao",
        "organiser_phone": "9845112233",
        "address": "Near Old Palace Gate, Kote Road",
        "event_timings": "07:00 AM – 09:30 PM",
        "category": "B",
        "category_suggested": "B",
        "expected_crowd": 5200,
        "past_incidents_count": 1,
        "past_fights_notes": "Minor traffic bottleneck in 2024.",
        "historical_troops_needed": 8,
        "land_type": "Government",
        "is_disputed": False,
        "landowner_noc_uploaded": True,
        "wave": "day_7",
        "has_dj": False,
        "lat": 13.9249,
        "lon": 75.5738,
        "app_status": "pending",
        "verification_status": "verified",
        "verified_lat": 13.92502,
        "verified_lon": 75.57391,
        "verification_notes": "Stage dimensions verified near municipal ground.",
        "clearances": {
            "police": "approved",
            "electricity_mescom": "approved",
            "fire": "pending",
            "municipal": "approved",
        },
        "owner_user_id": None,
    },
    {
        "id": "demo-pdl-003",
        "official_number": "SMG-DODD-9003",
        "station_code": "DODD",
        "name": "Doddapete Circle Sarvajanika Ganapathi",
        "committee_name": "Doddapete Cultural Trust",
        "organiser_name": "Naveen Shetty",
        "organiser_phone": "9900123456",
        "address": "Doddapete Circle, Near Bus Stand",
        "event_timings": "06:00 AM – 10:00 PM",
        "category": "A",
        "category_suggested": "A",
        "expected_crowd": 11000,
        "past_incidents_count": 3,
        "past_fights_notes": "Monitor sound levels closely near residential lane.",
        "historical_troops_needed": 16,
        "land_type": "Public_Road",
        "is_disputed": False,
        "landowner_noc_uploaded": True,
        "wave": "day_11",
        "has_dj": True,
        "lat": 13.9355,
        "lon": 75.5712,
        "app_status": "pending",
        "verification_status": "unverified",
        "verified_lat": None,
        "verified_lon": None,
        "verification_notes": "",
        "clearances": {
            "police": "approved",
            "electricity_mescom": "pending",
            "fire": "pending",
            "municipal": "pending",
        },
        "owner_user_id": "usr-organiser-demo",
    },
    {
        "id": "demo-pdl-004",
        "official_number": "SMG-JAYA-9004",
        "station_code": "JAYA",
        "name": "Jayanagar 2nd Stage Bala Ganapathi",
        "committee_name": "Jayanagar Residents Forum",
        "organiser_name": "Prakash Hegde",
        "organiser_phone": "9448001122",
        "address": "2nd Stage Park Corner, Jayanagar",
        "event_timings": "07:00 AM – 09:00 PM",
        "category": "C",
        "category_suggested": "C",
        "expected_crowd": 900,
        "past_incidents_count": 0,
        "past_fights_notes": "",
        "historical_troops_needed": 2,
        "land_type": "Private",
        "is_disputed": False,
        "landowner_noc_uploaded": True,
        "wave": "day_3",
        "has_dj": False,
        "lat": 13.9442,
        "lon": 75.5588,
        "app_status": "approved",
        "verification_status": "verified",
        "verified_lat": 13.94423,
        "verified_lon": 75.55882,
        "verification_notes": "Community hall courtyard; low risk.",
        "clearances": {
            "police": "approved",
            "electricity_mescom": "approved",
            "fire": "approved",
            "municipal": "approved",
        },
        "owner_user_id": None,
    },
    {
        "id": "demo-pdl-005",
        "official_number": "SMG-VINY-9005",
        "station_code": "VINY",
        "name": "Vinobhanagar 60ft Road Yuva Ganapathi",
        "committee_name": "Vinobhanagar Friends Circle",
        "organiser_name": "Kiran Gowda",
        "organiser_phone": "9741223344",
        "address": "60ft Road Cross, Vinobhanagar",
        "event_timings": "07:30 AM – 09:30 PM",
        "category": "B",
        "category_suggested": "B",
        "expected_crowd": 3200,
        "past_incidents_count": 0,
        "past_fights_notes": "",
        "historical_troops_needed": 5,
        "land_type": "Public_Road",
        "is_disputed": False,
        "landowner_noc_uploaded": True,
        "wave": "day_5",
        "has_dj": True,
        "lat": 13.9485,
        "lon": 75.5629,
        "app_status": "modification_requested",
        "verification_status": "flagged",
        "verified_lat": 13.94912,
        "verified_lon": 75.56341,
        "verification_notes": "Submitted pin is 87 m from actual stage placement; obstructs hospital turn.",
        "clearances": {
            "police": "pending",
            "electricity_mescom": "approved",
            "fire": "pending",
            "municipal": "pending",
        },
        "owner_user_id": "usr-organiser-demo",
    },
    {
        "id": "demo-pdl-006",
        "official_number": "SMG-TUNG-9006",
        "station_code": "TUNG",
        "name": "Gopala Extension Eco Ganapathi",
        "committee_name": "Gopala Green Youth",
        "organiser_name": "Anand Murthy",
        "organiser_phone": "9880445566",
        "address": "Gopala Main Road, Near Tank",
        "event_timings": "06:30 AM – 09:00 PM",
        "category": "C",
        "category_suggested": "C",
        "expected_crowd": 1400,
        "past_incidents_count": 0,
        "past_fights_notes": "",
        "historical_troops_needed": 3,
        "land_type": "Government",
        "is_disputed": False,
        "landowner_noc_uploaded": True,
        "wave": "day_5",
        "has_dj": False,
        "lat": 13.9178,
        "lon": 75.5521,
        "app_status": "approved",
        "verification_status": "verified",
        "verified_lat": 13.91782,
        "verified_lon": 75.55214,
        "verification_notes": "Clay eco-idol setup verified.",
        "clearances": {
            "police": "approved",
            "electricity_mescom": "approved",
            "fire": "approved",
            "municipal": "approved",
        },
        "owner_user_id": None,
    },
    {
        "id": "demo-pdl-007",
        "official_number": "SMG-SMGT-9007",
        "station_code": "SMGT",
        "name": "Nehru Road Heritage Ganapathi",
        "committee_name": "Nehru Road Traders Assoc",
        "organiser_name": "Mohan Kamath",
        "organiser_phone": "9844778899",
        "address": "Nehru Road, 55 m from Gandhi Bazaar",
        "event_timings": "07:00 AM – 10:00 PM",
        "category": "B",
        "category_suggested": "B",
        "expected_crowd": 4000,
        "past_incidents_count": 1,
        "past_fights_notes": "Close proximity to Gandhi Bazaar pandal — coordinate timings.",
        "historical_troops_needed": 7,
        "land_type": "Public_Road",
        "is_disputed": True,
        "landowner_noc_uploaded": False,
        "wave": "day_11",
        "has_dj": True,
        "lat": 13.9312,
        "lon": 75.5691,
        "app_status": "rejected",
        "verification_status": "flagged",
        "verified_lat": 13.93122,
        "verified_lon": 75.56914,
        "verification_notes": "Overlaps existing approved pandal perimeter and land dispute pending.",
        "clearances": {
            "police": "rejected",
            "electricity_mescom": "pending",
            "fire": "pending",
            "municipal": "rejected",
        },
        "owner_user_id": None,
    },
]

DEMO_FORCES = [
    ("demo-frc-1", "KSRP Platoon Alpha", "KSRP", "standby", 13.9315, 75.5675),
    ("demo-frc-2", "DAR Mobile Unit 01", "DAR", "standby", 13.9261, 75.5748),
    ("demo-frc-3", "Civil Hoysala 04", "Civil", "standby", 13.9420, 75.5592),
    ("demo-frc-4", "DAR Rapid Response 02", "DAR", "deployed", 13.9359, 75.5715),
]

DEMO_HISTORICAL = [
    (2024, "SMGT", 48, 44, 4, 5, 19, "Smooth immersion with 2-hour diversion at Gandhi Bazaar."),
    (2024, "KOTE", 36, 34, 2, 2, 11, "Tunga Ghat lighting upgraded."),
    (2024, "DODD", 32, 29, 3, 4, 15, "Extra DAR platoon prevented crowding."),
    (2024, "JAYA", 24, 24, 0, 0, 6, "Zero major incidents."),
    (2024, "TUNG", 28, 27, 1, 1, 8, "Artificial eco-tank reduced river load."),
    (2024, "VINY", 30, 28, 2, 2, 10, "Parking managed near Alkola."),
    (2025, "SMGT", 54, 51, 3, 3, 14, "QR certificates speeded up field checks."),
    (2025, "KOTE", 39, 37, 2, 1, 9, "Slot system cut ghat wait time by 35%."),
    (2025, "DODD", 35, 32, 3, 2, 12, "Early DJ compliance checks effective."),
    (2025, "JAYA", 27, 27, 0, 0, 5, "Best compliance score in city."),
    (2025, "TUNG", 31, 30, 1, 1, 7, "Eco-idol participation rose to 68%."),
    (2025, "VINY", 33, 31, 2, 1, 8, "Additional CCTV covered 60ft road."),
]


def seed_demo_data(connection) -> dict:
    """Idempotently populate realistic Shivamogga Ganapathi festival sample data."""
    today = date.today()
    # Ensure demo users exist
    demo_users = [
        ("usr-admin-demo", "admin@shivamoggapolice.demo", "SP Control Room Admin", "08182-222200", "Admin@2026!", "admin", "SMGT", "Shivamogga District Police"),
        ("usr-officer-demo", "officer@shivamoggapolice.demo", "PSI Mahesh Gowda", "9845000101", "Officer@2026!", "officer", "SMGT", "Shivamogga Town PS"),
        ("usr-organiser-demo", "organiser@ganapathi.demo", "Ramesh Kulkarni", "9845000202", "Organiser@2026!", "organiser", "SMGT", "Gandhi Bazaar Mitra Mandali"),
    ]
    for uid, email, full_name, phone, pw, role, station, committee in demo_users:
        connection.execute(
            """
            INSERT INTO users (id, email, full_name, phone, password_hash, role, station_code, committee_name)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (email) DO NOTHING
            """,
            (uid, email, full_name, phone, hash_password(pw), role, station, committee),
        )

    pandals_added = 0
    for item in DEMO_PANDALS:
        wave_days = {"day_1": 1, "day_3": 3, "day_5": 5, "day_7": 7, "day_11": 11}.get(item["wave"], 11)
        install_dt = today
        immerse_dt = today + timedelta(days=wave_days)
        row = connection.execute(
            """
            INSERT INTO pandals (
                id, official_number, station_code, name, committee_name,
                category, category_suggested, category_confirmed, expected_crowd,
                past_incidents_count, past_fights_notes, historical_troops_needed,
                land_type, is_disputed, landowner_noc_uploaded, installation_date,
                immersion_day_wave, immersion_date, has_dj, registration_type,
                geom, is_simulation, owner_user_id, organiser_name, organiser_phone,
                address, event_timings, verification_status, verified_by,
                verified_lat, verified_lon, verified_at, verification_notes, festival_year
            )
            VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, TRUE, %s,
                %s, %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s, 'registered',
                ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE, %s, %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s, %s, 2026
            )
            ON CONFLICT (id) DO NOTHING
            RETURNING id
            """,
            (
                item["id"],
                item["official_number"],
                item["station_code"],
                item["name"],
                item["committee_name"],
                item["category"],
                item["category_suggested"],
                item["expected_crowd"],
                item["past_incidents_count"],
                item["past_fights_notes"],
                item["historical_troops_needed"],
                item["land_type"],
                item["is_disputed"],
                item["landowner_noc_uploaded"],
                install_dt,
                item["wave"],
                immerse_dt,
                item["has_dj"],
                item["lon"],
                item["lat"],
                item["owner_user_id"],
                item["organiser_name"],
                item["organiser_phone"],
                item["address"],
                item["event_timings"],
                item["verification_status"],
                "PSI Mahesh Gowda" if item["verification_status"] != "unverified" else "",
                item["verified_lat"],
                item["verified_lon"],
                datetime.now(timezone.utc) if item["verification_status"] != "unverified" else None,
                item["verification_notes"],
            ),
        ).fetchone()
        if row:
            pandals_added += 1

        app_id = f"demo-app-{item['id']}"
        remarks_map = {
            "approved": "All department clearances verified. Maintain emergency exit clearance.",
            "rejected": "Overlaps approved pandal zone and unresolved land dispute.",
            "modification_requested": "Please relocate stage pin 50 m north to clear ambulance turning radius.",
            "pending": "",
        }
        connection.execute(
            """
            INSERT INTO applications (id, pandal_id, status, officer_remarks, decided_by, decided_at)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (pandal_id) DO NOTHING
            """,
            (
                app_id,
                item["id"],
                item["app_status"],
                remarks_map.get(item["app_status"], ""),
                "PSI Mahesh Gowda" if item["app_status"] != "pending" else "",
                datetime.now(timezone.utc) if item["app_status"] != "pending" else None,
            ),
        )
        for dept, st in item["clearances"].items():
            connection.execute(
                """
                INSERT INTO application_clearances (application_id, department, status, remarks)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (application_id, department) DO NOTHING
                """,
                (app_id, dept, st, "Demo clearance record" if st != "pending" else ""),
            )

    # Police forces
    for fid, unit_name, ftype, status, lat, lon in DEMO_FORCES:
        connection.execute(
            """
            INSERT INTO police_forces (id, unit_name, type, status, geom)
            VALUES (%s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326))
            ON CONFLICT (unit_name) DO NOTHING
            """,
            (fid, unit_name, ftype, status, lon, lat),
        )

    # Processions
    proc_route_1 = {
        "type": "LineString",
        "coordinates": [
            [75.5688, 13.9308],
            [75.5715, 13.9292],
            [75.5750, 13.9268],
            [75.5818, 13.9234],
        ],
    }
    proc_route_2 = {
        "type": "LineString",
        "coordinates": [
            [75.5521, 13.9178],
            [75.5495, 13.9167],
            [75.5462, 13.9154],
        ],
    }
    for pid, pandal_id, start_n, end_n, route, dist, imm_id, app_st, dj, last_lon, last_lat, status in [
        ("demo-proc-1", "demo-pdl-001", "Gandhi Bazaar Main Road", "Tunga River — Kote Immersion Ghat", proc_route_1, 1850.0, "imm-tunga-kote", "approved", True, 75.5715, 13.9292, "in_progress"),
        ("demo-proc-2", "demo-pdl-006", "Gopala Extension", "Gopala Tank — Artificial Immersion Pond", proc_route_2, 740.0, "imm-gopi-tank", "pending", False, None, None, "queued"),
    ]:
        connection.execute(
            """
            INSERT INTO processions (
                id, pandal_id, route_geom, route_geojson, has_dj, status,
                last_point, start_name, end_name, scheduled_start, estimated_duration_min,
                approval_status, reviewed_by, review_remarks, immersion_point_id,
                distance_m, sensitive_zone_status, congestion_note
            )
            VALUES (
                %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), %s, %s, %s,
                CASE WHEN %s::double precision IS NOT NULL
                     THEN ST_SetSRID(ST_MakePoint(%s, %s), 4326) ELSE NULL END,
                %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
            )
            ON CONFLICT (id) DO NOTHING
            """,
            (
                pid,
                pandal_id,
                json.dumps(route),
                Jsonb(route),
                dj,
                status,
                last_lon,
                last_lon,
                last_lat,
                start_n,
                end_n,
                datetime.now(timezone.utc) + timedelta(days=5),
                75,
                app_st,
                "PSI Mahesh Gowda" if app_st == "approved" else "",
                "Approved with sound-off zone near Kote junction." if app_st == "approved" else "",
                imm_id,
                dist,
                "alert" if pid == "demo-proc-1" else "clear",
                "Expected slow movement at Nehru Road cross between 6–8 PM." if pid == "demo-proc-1" else "Low congestion corridor.",
            ),
        )

    # Immersion slots
    for sid, imm_id, pdl_id, d_offset, st_t, end_t, st in [
        ("demo-slot-1", "imm-tunga-kote", "demo-pdl-001", 11, "18:00", "20:00", "scheduled"),
        ("demo-slot-2", "imm-tunga-bheema", "demo-pdl-002", 7, "17:00", "19:00", "scheduled"),
        ("demo-slot-3", "imm-gopi-tank", "demo-pdl-006", 5, "16:00", "18:00", "scheduled"),
        ("demo-slot-4", "imm-alkola-tank", "demo-pdl-004", 3, "16:30", "18:00", "immersed"),
    ]:
        connection.execute(
            """
            INSERT INTO immersion_slots (id, immersion_point_id, pandal_id, slot_date, start_time, end_time, status, notes)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (sid, imm_id, pdl_id, today + timedelta(days=d_offset), st_t, end_t, st, "Assigned via immersion wave coordinator."),
        )

    # Safety inspections & corrective actions
    insp_data = [
        (
            "demo-insp-1",
            "demo-pdl-001",
            "pass",
            "pass",
            "pass",
            "pass",
            "pass",
            "Insulated wiring, two ABC fire extinguishers, steel barricading verified.",
            "",
        ),
        (
            "demo-insp-2",
            "demo-pdl-002",
            "pass",
            "warn",
            "pass",
            "warn",
            "deficiencies_found",
            "Sand buckets present; fire extinguisher refill overdue and secondary exit signage missing.",
            "Preliminary automated flag: fire readiness & crowd egress signage require officer follow-up.",
        ),
        (
            "demo-insp-3",
            "demo-pdl-003",
            "fail",
            "warn",
            "pass",
            "pass",
            "fail",
            "Exposed cable joints near decorative lighting arch; immediate insulation required.",
            "Preliminary automated flag: electrical shock hazard detected in checklist.",
        ),
    ]
    for iid, pid, el, fi, st, cr, ov, obs, ai_note in insp_data:
        connection.execute(
            """
            INSERT INTO safety_inspections (
                id, pandal_id, inspector_user_id, inspector_name,
                electrical_status, fire_status, structural_status, crowd_status,
                checklist, overall_status, observations, ai_preliminary_note, lat, lon
            )
            VALUES (%s, %s, 'usr-officer-demo', 'PSI Mahesh Gowda', %s, %s, %s, %s, %s, %s, %s, %s, 13.9308, 75.5688)
            ON CONFLICT (id) DO NOTHING
            """,
            (
                iid,
                pid,
                el,
                fi,
                st,
                cr,
                Jsonb({
                    "earthing_checked": el == "pass",
                    "extinguisher_present": fi == "pass",
                    "stage_braced": st == "pass",
                    "emergency_exit_clear": cr == "pass",
                }),
                ov,
                obs,
                ai_note,
            ),
        )

    for cid, iid, pid, cat, summary, status, action in [
        ("demo-ca-1", "demo-insp-2", "demo-pdl-002", "fire", "Refill expired CO2 fire extinguisher and add exit arrow sign.", "open", ""),
        ("demo-ca-2", "demo-insp-3", "demo-pdl-003", "electrical", "Replace exposed cable joints with waterproof junction box.", "submitted", "Electrician replaced joints; awaiting re-inspection."),
    ]:
        connection.execute(
            """
            INSERT INTO corrective_actions (id, inspection_id, pandal_id, category, issue_summary, action_taken, status, due_date, updated_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'PSI Mahesh Gowda')
            ON CONFLICT (id) DO NOTHING
            """,
            (cid, iid, pid, cat, summary, action, status, today + timedelta(days=2)),
        )

    # Grievances
    for gid, code, cat, prio, note, stn, pid, desc, lat, lon, st, assigned, action in [
        ("demo-grv-1", "GRV-2026-9001", "noise", "high", "Auto-tagged noise/DJ keyword; routed to nearest station SMGT.", "SMGT", "demo-pdl-001", "Loudspeaker volume very high past 9:45 PM near Gandhi Bazaar cross.", 13.9310, 75.5685, "in_progress", "PSI Mahesh Gowda", "Patrol warned committee to lower volume before 10 PM."),
        ("demo-grv-2", "GRV-2026-9002", "traffic", "medium", "Auto-tagged road blockage keyword; routed to DODD.", "DODD", "demo-pdl-003", "Decorative arch partially blocking left turn toward bus stand.", 13.9352, 75.5715, "acknowledged", "ASI Ravi Kumar", "Site measurement scheduled."),
        ("demo-grv-3", "GRV-2026-9003", "safety", "critical", "Auto-tagged live wire/electrical hazard; elevated priority.", "VINY", "demo-pdl-005", "Temporary wire hanging low across 60ft road footpath.", 13.9486, 75.5631, "resolved", "MESCOM Liaison", "Cable raised to 5.2 m and insulated."),
        ("demo-grv-4", "GRV-2026-9004", "sanitation", "low", "Auto-tagged waste/cleaning keyword; routed to KOTE.", "KOTE", "demo-pdl-002", "Floral waste piling up near Kote road entrance.", 13.9248, 75.5736, "submitted", "", ""),
    ]:
        connection.execute(
            """
            INSERT INTO grievances (
                id, tracking_code, category, auto_priority, ai_classification_note,
                station_code, pandal_id, description, reporter_name, reporter_phone,
                lat, lon, geom, status, assigned_officer, action_taken
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'Citizen Reporter', '', %s, %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (gid, code, cat, prio, note, stn, pid, desc, lat, lon, lon, lat, st, assigned, action),
        )

    # Incidents
    for inc_id, pid, off_num, itype, sev, st, desc, lat, lon in [
        ("demo-inc-1", "demo-pdl-003", "SMG-DODD-9003", "crowd_surge", "high", "acknowledged", "Queue spillback onto Doddapete main road during evening aarti.", 13.9355, 75.5712),
        ("demo-inc-2", "demo-pdl-005", "SMG-VINY-9005", "location_mismatch", "medium", "new", "Stage erected ~87 m away from approved coordinates near turn.", 13.9491, 75.5634),
    ]:
        connection.execute(
            """
            INSERT INTO incidents (id, pandal_id, official_number, incident_type, severity, status, description, geom, is_simulation)
            VALUES (%s, %s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), FALSE)
            ON CONFLICT (id) DO NOTHING
            """,
            (inc_id, pid, off_num, itype, sev, st, desc, lon, lat),
        )

    # Alerts
    for aid, atype, sev, title, msg, etype, eid in [
        ("demo-alt-1", "OVERLAP_DETECTED", "warning", "Potential Pandal Overlap", "SMG-SMGT-9007 (Nehru Road) is within 60 m of SMG-SMGT-9001 (Gandhi Bazaar).", "pandal", "demo-pdl-007"),
        ("demo-alt-2", "INSPECTION_DEFICIENCY", "critical", "Electrical Deficiency Open", "SMG-DODD-9003 failed electrical safety check — exposed cable joints.", "inspection", "demo-insp-3"),
        ("demo-alt-3", "SENSITIVE_ZONE_ROUTE", "warning", "Procession Sensitive Zone Check", "Gandhi Bazaar Day-11 route passes near a mapped quiet zone. Enforce DJ off.", "procession", "demo-proc-1"),
        ("demo-alt-4", "GRIEVANCE_HIGH", "warning", "High-Priority Noise Grievance", "GRV-2026-9001 escalated for SMGT station patrol.", "grievance", "demo-grv-1"),
    ]:
        connection.execute(
            """
            INSERT INTO alerts (id, alert_type, severity, title, message, entity_type, entity_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (aid, atype, sev, title, msg, etype, eid),
        )

    # Historical records
    for yr, stn, tp, ta, tr, ti, tg, notes in DEMO_HISTORICAL:
        connection.execute(
            """
            INSERT INTO historical_records (
                id, festival_year, station_code, total_pandals, total_approved,
                total_rejected, total_incidents, total_grievances, notes
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (festival_year, station_code) DO NOTHING
            """,
            (f"hist-{yr}-{stn}", yr, stn, tp, ta, tr, ti, tg, notes),
        )

    return {
        "seeded": True,
        "demo_pandals_added": pandals_added,
        "note": "Sample Shivamogga Ganapathi festival demonstration dataset loaded.",
    }
