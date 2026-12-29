# UTSAV (ಉತ್ಸವ) — Shivamogga District Police Ganapathi Festival Platform

An integrated, real-time GIS and operations platform built for **Shivamogga District Police** to manage the full Ganapathi festival lifecycle — from pandal registration, multi-department permissions, and sensitive-zone route planning to live procession GPS tracking, geo-tagged photo check-ins, public grievances, and post-festival reporting.

> Built for **PS-03: Ganapathi Pandal Geotagging and Safety Platform** (Code for the District Hackathon, Shivamogga).

---

## Quick Start (One Click)

**Prerequisite:** Install [Docker Desktop](https://www.docker.com/products/docker-desktop/).

| OS | Start Everything | Stop Everything |
| --- | --- | --- |
| **macOS** | Double-click **`Start Utsav.command`** | Double-click **`Stop Utsav.command`** |
| **Windows** | Double-click **`Start-Utsav.bat`** | Double-click **`Stop-Utsav.bat`** |

The start script automatically:
1. Checks Docker and starts **Docker Desktop** if it is not running yet.
2. Generates a `.env` file from `.env.example` with fresh random local secrets (only if `.env` does not exist).
3. Builds and starts the full stack (`PostgreSQL/PostGIS`, `Redis`, `MinIO`, `FastAPI`, `React/Vite`, `Nginx`).
4. Waits for `http://localhost/api/health` to return `200` and opens **`http://localhost`** in your browser.

### Manual Start (CLI)

```bash
cp .env.example .env
# Fill TRACKING_ADMIN_TOKEN, NOC_SIGNING_SECRET, and AUTH_SESSION_SECRET in .env
docker compose --env-file .env -f infra/docker-compose.yml up --build -d
```

To stop:

```bash
docker compose --env-file .env -f infra/docker-compose.yml down
```

---

## Local URLs & Accounts

| Service | URL |
| --- | --- |
| **Web Application** | http://localhost |
| **FastAPI Docs (Swagger)** | http://localhost:8000/docs |
| **Health / Ready Probes** | http://localhost/api/health · http://localhost/ready |
| **MinIO Object Storage Console** | http://localhost:9001 |
| **Public Scan-the-Pandal QR Report** | http://localhost/#/report?pandal=SMG-KOTE-0001 |

### Local Demo Accounts (Role-Based Access)

| Role | Email | Password | Portal |
| --- | --- | --- | --- |
| **Admin (SP Control Room)** | `admin@shivamoggapolice.demo` | `Admin@2026!` | Police Command Center + Administration |
| **Officer (PSI / Field)** | `officer@shivamoggapolice.demo` | `Officer@2026!` | Police Command Center (no admin settings) |
| **Organiser (Committee)** | `organiser@ganapathi.demo` | `Organiser@2026!` | Minimal Organiser Portal |

> Authentication uses `scrypt` password hashing and `HttpOnly` HMAC-SHA256 session cookies (`utsav_session`). Protected police endpoints return `401` when unauthenticated and `403` for organisers.

---

## Separated Role Portals

1. **Police Command Center (Admin & Officers)** — Full GIS dashboard, **All Mandals (Live)** dossier, permission reviews, location verification, rapid spot logging, 4D clash simulator, force coverage gaps, inspections, compliance, grievances, incidents, alerts, reports, offline QR verifier, and administration.
2. **Organiser Portal** — Clean, focused view with only **My Dashboard** and **My Applications & QR**:
   - Police-approved **procession route map** (with sensitive zones crossed), **immersion time slot**, **A/B/C category**, **police remarks**, and **QR Pass**.
   - **Live GPS Tracking** (`15 s` heartbeat with explicit consent) + **periodic geo-tagged camera photo check-in pop-ups** (`1 min demo / 5 / 15 / 30 min`).
3. **Public Portal (No Login Required)** — Explore festival map layers, submit/track citizen grievances (`GRV-YYYY-0001`), verify QR tokens, or scan a pandal's printed complaint QR (`#/report?pandal=ID`).

---

## Features & Innovations

### Core 15-Screen Festival Lifecycle
| Module / Screen | What Works End-to-End |
| --- | --- |
| **Login & Public Registration** | Role-based cookie auth, organiser self-registration, public status tracker by `SMG-STATION-0001` |
| **Pandal Registration & Docs** | Auto-generated `SMG-{STATION}-{0001}` IDs, GPS pin, overlap detection, private **MinIO** uploads with audit-logged downloads |
| **Approve / Hold / Reject + Route Package** | `On Hold`, `Request Mod`, `Reject`, and **`Approve & Assign Route`**: auto-computes nearest immersion point, OSRM road-snapped route, red zones crossed, open time slot (with **10:00 PM** cutoff warning), suggested **`A / B / C` class** with reasons, and signed QR certificate |
| **Post-Approval A / B / C Classification** | Inline officer reclassification (`PATCH /api/platform/pandals/{id}/classify-final`) |
| **Signed QR Verification & Revocation** | HMAC-SHA256 verification, tamper rejection, and instant revocation |
| **GIS Map Dashboard** | Pure **Leaflet + OpenStreetMap** locked strictly to the **Shivamogga District boundary** (`maxBoundsViscosity: 1.0`, inverse outside mask), real OSRM turn-by-turn directions, hybrid PostGIS + Nominatim geocoding, toggleable layers (`Pandals`, `Red Zones`, `Road Closures`, `Hotspots`, `Routes`, `Ref Corridors`, `Immersion`, `Incidents`, `Forces`, `OSM Places`) |
| **All Mandals (Live) Console** | Single Admin/Officer screen listing every mandal with live status, off-route warnings, **`Unlock Map & Show Live Pin`** (when GPS is outside district bounds), green **actual GPS breadcrumb trail**, **Geo-Photos gallery + lightbox**, docs/QR, inspections, and grievances |
| **Field Location Verification** | PostGIS GPS drift calculation in meters + field photo upload |
| **Procession & Immersion Management** | Route submission, road restrictions, alternative OSRM route suggestion, route sharing, GeoJSON export, **4 real OSM water-body immersion points** (tagged `unverified` until confirmed), slot capacity management |
| **Safety Inspection & Compliance** | Electrical/fire/structural/crowd checklists, auto-generated corrective actions, deficiency alerts |
| **Public Grievance Portal & Incidents** | Zero-login filing, auto tracking IDs (`GRV-YYYY-0001`), Kannada + English keyword classification, station routing, officer assignment |
| **Alerts & Notifications** | Real-time PostgreSQL-persisted alerts broadcast over **WebSocket** (`/api/operations/events`) |
| **Reports & Analytics** | KPI summaries, station-wise & wave breakdowns, historical year archiving, printable reports, **CSV exports** |
| **Administration** | Users & roles, police stations, settings, and append-only `audit_logs` |

### PS-03 & Hackathon Innovations
- **4D Procession Clash & Time-Scrubber Simulator:** Uses PostGIS `ST_LineInterpolatePoint` every `5 min` to project moving procession markers (`Play/Pause` slider), flags clashes (`≤150 m` at the same timestamp) and post-10 PM overruns, and applies a **1-click staggered start time**.
- **Smart Force Coverage Gaps:** Cross-references real OSM red zones crossed by routes against `police_forces`, flagging uncovered sensitive zones and recommending the nearest standby unit with estimated drive ETA.
- **Procession Watchdog & Breadcrumb Trail:** Live volunteer/organiser phone GPS every `15 s` with explicit consent; alerts if **>50 m off-route** or **stopped ≥10 min**.
- **Geo-Tagged Checkpoint Photo Pop-Ups:** Prompts organisers at configurable intervals to snap a live camera photo stamped with GPS, timestamp, and distance from approved route.
- **Ambulance Access Check:** Detects real OSM hospitals impacted by a route.
- **Safe Passage (Height vs Low Wires):** Compares `idol_height_m + trailer_height_m + margin` against mapped `route_hazards` clearance (displays explicit disclaimer that unmapped wires are invisible).
- **Scan-the-Pandal QR Complaint:** Each pandal gets a printable public complaint QR (`#/report?pandal=ID`) — zero login or address typing.
- **"Me Too" Complaint Merging & Split:** Automatically merges complaints of the same category within `100 m` and `30 min` into one escalated incident (`report_count`); officers can split incorrectly merged reports.
- **Explainable Risk Score:** Transparent factor-by-factor score (`crowd`, `past incidents`, `DJ`, `disputed land`, `sensitive zones`) with suggested `A/B/C` class.
- **Kannada Picture + Voice Assisted Filing Wizard:** One question per screen, icon buttons, `kn-IN` audio read-back & speech input, and **Constable Assisted Mode** logged in `audit_logs`.
- **10-Second Rapid Spot Log:** Beat-constable capture for sudden/unregistered pandals issuing **`UNREG-{STATION}-{0001}`**, overlap check, nearest red zones, and SHO alert.
- **Offline-Verifiable Ed25519 QR & Inspection Sync:** RFC 8032 **Ed25519** signing (`UTS1.<payload>.<sig>`), `IndexedDB` public-key + revocation-list cache for zero-network verification via Web Crypto, and offline safety inspection queue with **Sync Now**.

---

## Real Shivamogga GIS & Public-Record Data

No demo pandals or fake alerts are auto-seeded on startup. Real datasets loaded:
- **191 Sensitive Red Zones (OpenStreetMap):** `58` hospitals, `14` nursing homes, `27` clinics, `21` mosques, `34` religious sites, and `37` schools/colleges (`GET /api/platform/red-zones`). Visual halos are scaled compactly (`26–48 m`) on the map for readability; PostGIS checks use the full quiet/exclusion radii (`75–150 m`).
- **4 Immersion Water Bodies (OpenStreetMap):** Tunga River (Kote Bank & Bheemana Katte), Mandli water body, and Navule Lake — explicitly tagged `data_source='osm_water'` and `verification_status='unverified'` until field officers verify them.
- **7 Public-Record Reference Entries (2024–2026):** Compiled from *The Hindu*, *Times of India*, *Sept 2025 Police Traffic Plan*, and *Shivamogga City Corporation* — kept strictly separate from live operational counts (`GET /api/platform/public-records`, toggleable **`Ref Corridors`** layer on map + card in **Reports & Analytics**):
  - Sep 2025 Hindu Mahasabha Ganapati logged corridor (OSRM road-snapped, **`5,931 m`**)
  - Sep 2024 core stretch corridor (OSRM road-snapped, **`5,109 m`**)
  - Sep 2026 Sunni Jamia Masjid checkpoint (`~5:30 pm`)
  - Sep 2025 road closures (`Kote Road`, `Old Barline Road`), corridor parking ban & bypass diversions
  - Aug 2025 City Corporation mobile immersion tankers & 200 L HDPE drums (Wards `6, 12, 13, 17, 21–26`, Zone Office-02)
  - Historical security deployment benchmarks (`Sep 2024: ~3,500 personnel, RAF/QRT/DAR/KSRP, 5 drones, 100 videographers` · `Sep 2026: >3,000 personnel`)

### Seed / Refresh GIS & Public-Record Scripts

```bash
# Scan real Shivamogga sensitive red zones from OpenStreetMap Overpass
docker compose --env-file .env -f infra/docker-compose.yml exec -T api python - < scripts/scan_red_zones.py

# Load attributed 2024–2026 Shivamogga public-record corridors & advisories
docker compose --env-file .env -f infra/docker-compose.yml exec -T api python - < scripts/seed_public_records.py
```

---

## Architecture & Repository Layout

```text
UTSAV/
├── apps/
│   ├── api/                        # FastAPI modular monolith + PostGIS + MinIO + Redis
│   │   ├── main.py                 # App entrypoint, lifespan migrations & router mounts
│   │   ├── auth.py                 # scrypt hashing, HttpOnly cookie sessions, RBAC, audit logs
│   │   ├── db_bootstrap.py         # Idempotent schema migrations & default stations/users
│   │   ├── platform_api.py         # Core lifecycle APIs (pandals, docs, apps, inspections, grievances, analytics)
│   │   ├── approval_workflow.py    # Red zones, Approval Package, On Hold, A/B/C classify, public records
│   │   ├── command_innovations.py  # Organiser plans, 4D clash sim, force gaps, rapid log, wizard, Ed25519 QR
│   │   ├── live_tracking_api.py    # GPS breadcrumbs, geo-tagged checkpoint photos, All Mandals dossier
│   │   ├── innovations_api.py      # Watchdog, Ambulance Check, Scan QR complaint, Me-Too Merge/Split, Safe Passage, Risk Score
│   │   ├── route_engine.py         # Road restrictions, corridor conflicts, alt routes, sharing, GeoJSON export
│   │   ├── gis.py                  # OSRM directions, hybrid geocode, Overpass cache, optional TomTom traffic config
│   │   └── operations.py           # WebSocket hub, clearances, HMAC QR signing, force dispatch, 10 PM monitor
│   └── web/                        # React 18 + Vite + Leaflet + OpenStreetMap
│       └── src/
│           ├── App.jsx             # Role-isolated shell, animated sidebar, WebSocket live sync
│           ├── platform.css        # Design system + strictly scoped .org-* organiser theme
│           ├── lib/                # api.js, i18n.js (role nav menus), shivamoggaDistrict.json
│           └── components/         # MapPanel, PlatformViews, OperationsViews, OrganiserDashboardView,
│                                   # LiveProcessionTracker, AllMandalsView, ClashSimulatorView,
│                                   # KannadaWizardView, RapidLogView, OfflineFieldView, ScanReportPage, ...
├── infra/
│   ├── docker-compose.yml          # db (PostGIS), redis, minio, api, web, nginx
│   ├── nginx/                      # Reverse proxy routing / and /api + WebSocket upgrades
│   └── postgres/init.sql           # Base PostGIS schema
├── scripts/                        # scan_red_zones.py, seed_gis.py, seed_public_records.py
├── tests/                          # 103+ automated pytest unit & integration tests
├── Start Utsav.command             # One-click macOS launcher
├── Stop Utsav.command              # One-click macOS stopper
├── Start-Utsav.bat                 # One-click Windows launcher
└── Stop-Utsav.bat                  # One-click Windows stopper
```

---

## Configuration (`.env`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostGIS connection string (`db:5432` inside Docker) |
| `REDIS_URL` | Yes | Redis cache & pub/sub endpoint |
| `MINIO_ENDPOINT`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `MINIO_BUCKET` | Yes | Private object storage for documents, verification & checkpoint photos |
| `NOC_SIGNING_SECRET`, `AUTH_SESSION_SECRET`, `TRACKING_ADMIN_TOKEN` | Yes | Auto-generated locally by the one-click launchers |
| `ED25519_PRIVATE_KEY_HEX` | Optional | Explicit Ed25519 seed (defaults to deterministic SHA-256 derivation from `NOC_SIGNING_SECRET`) |
| `TOMTOM_API_KEY` | Optional | Enables commercial live traffic flow tile overlay |
| `GEMINI_API_KEY` | Optional | Enables Gemini-assisted Kannada translation |
| `COOKIE_SECURE` | Optional | Set to `true` when serving over HTTPS/TLS in production |

---

## Running Tests & Frontend Build

```bash
# Backend pytest suite (runs inside the API Docker image)
docker run --rm -v "$(pwd):/work" -w /work -e PYTHONPATH=/work/apps/api infra-api python -m pytest -q

# Production frontend bundle check
docker compose --env-file .env -f infra/docker-compose.yml exec -T web npm run build
```

---

## Honest Limits & Production Roadmap

This is a working hackathon prototype backed by real PostGIS, MinIO, Redis, WebSockets, OpenStreetMap, and OSRM. Before live police deployment:
- **Browser GPS:** Web-based live tracking pauses if the organiser locks their phone screen or closes the tab; a native mobile wrapper is recommended for continuous background tracking.
- **Unmapped hazards & ghats:** OpenStreetMap immersion points are tagged `unverified`, and unmapped overhead wires are invisible to Safe Passage checks (never treated as physically safe without MESCOM/field sign-off).
- **Optional external services:** Live commercial traffic tiles (`TOMTOM_API_KEY`), SMS/OTP gateway integration, and cloud-hosted HTTPS are required for full field rollout (HTTPS is required by browsers for camera/GPS/mic outside `localhost`).
- **OpenStreetMap attribution:** Map tiles and GIS features are © OpenStreetMap contributors (ODbL). Do not bulk-download public OSM tiles.
