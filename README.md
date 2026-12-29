# Shivamogga Event Safety Platform

Local development demonstration for event-route planning with FastAPI, PostGIS,
Redis, React/Leaflet, and Nginx.

## Workflow coverage

This is the GIS/voice foundation, not the complete 15-screen operational
platform. Of the requested journey, only these parts have working code so far:

| Flow | Current status |
| --- | --- |
| 1. Login | Not implemented |
| 2. Public registration | Not implemented |
| 3. Pandal registration | Partial: officer-entered pandal survey and official number; no organiser account or public application |
| 4. Permission management | Partial: four manually updated department clearances and signed QR; no role-based approval workflow |
| 5. GIS dashboard | Partial: OSM map with pandals, field spots, force units, incidents, and religious-site checks; no KGIS jurisdiction layer |
| 6. Location verification | Partial: GPS/photo field-spot reporting; submitted-location comparison and overlap review are not implemented |
| 7. Procession route planning | Partial: OSRM-snapped two-point route and isolated demo simulation |
| 8. Immersion management | Partial: immersion-wave summary and procession status; no site capacity/scheduling |
| 9. Safety inspection | Not implemented |
| 10. Compliance tracking | Not implemented |
| 11. Public grievance portal | Not implemented |
| 12. Incident management | Partial: SOS, field-spot reports, and nearest manually entered force dispatch; no public grievance intake or officer assignment |
| 13. Alerts and notifications | Partial: in-process WebSocket alerts for operational events and simulation off-route alerts |
| 14. Reports and analytics | Not implemented |
| 15. Administration | Partial: demo GIS/force entry only; no users, roles, audit-log administration, or jurisdiction editor |

The participant-controlled, no-install location-link flow is implemented as a
demonstration. Staff can create a private link and share it manually through
WhatsApp or another channel. It does not send SMS, store phone numbers, or
track a person just because their phone number is known. The participant must
open the link, agree to sharing, grant browser location permission, and tap
Start; they can stop sharing at any time.

## Start the stack

Requirements: Docker Desktop with Compose v2.

```powershell
Copy-Item .env.example .env
docker compose -f infra/docker-compose.yml up --build -d
```

Open <http://localhost> for the map, <http://localhost:8000/docs> for the API
documentation, and <http://localhost:9001> for the MinIO console. Existing
Postgres volumes need the updated initialization SQL applied once:

```powershell
docker compose -f infra/docker-compose.yml exec -T db psql -U festival -d festival_ops -f /docker-entrypoint-initdb.d/001-init.sql
```

Seed mapped hospitals and police facilities:

```powershell
docker compose -f infra/docker-compose.yml exec -e PYTHONPATH=/app api python /scripts/seed_gis.py
```

The seeder and live GIS endpoint use OpenStreetMap/Overpass. Data is ©
OpenStreetMap contributors and available under the Open Database License; keep
the attribution visible. No synthetic hazard or venue is inserted by the
seeder.

## Live GIS and simulation API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/gis/live-osm` | Query real Shivamogga hospitals, schools, water bodies and rivers from Overpass; return an explicitly labelled Redis or seeded-OSM cache when the provider is unavailable. |
| `POST /api/gis/snap-route` | Request a street-snapped driving route from OSRM. |
| `POST /api/simulation/runs` | Fetch a real OSRM route and OSM features, save an isolated simulation record, and use PostGIS to measure nearby mapped places and verified MESCOM hazards. |
| `POST /api/simulation/runs/{id}/pings` | Save a test GPS ping in the simulation table and calculate its distance from the PostGIS route. More than 50 m triggers a WebSocket alert. |
| `WS /api/simulation/runs/{id}/events` | Receive off-route simulation alerts. |
| `POST /api/simulation/reset` | Remove only records marked `is_simulation = true`; it does not delete live or cached OSM data. |
| `POST /api/translation/translate` | Translate a reviewed, user-submitted transcript into English or Kannada using the server-side Gemini API key. |
| `POST /api/tracking/sessions` | Create a short-lived participant link; requires the demo tracking administrator key. |
| `GET /api/tracking/sessions` | List unexpired links and their latest non-expired location; requires the demo key. |
| `/api/tracking/participant/*` | Read a link's event, explicitly start sharing, update current location, and stop sharing using the private link token. |
| `DELETE /api/tracking/sessions/{id}` | Revoke a link and delete its current location; requires the demo key. |

### Participant location sharing (demonstration only)

1. Generate a new administrator key locally with
   `python -c "import secrets; print(secrets.token_urlsafe(32))"` and set it as
   `TRACKING_ADMIN_TOKEN` in `.env` (do not put it in chat or commit it).
   Recreate the API service after changing the value with
   `docker compose -f infra/docker-compose.yml up -d --force-recreate api`.
2. Open **Organizer live-tracking links** in the web app, enter that key, and
   create an event link with a 1–24 hour lifetime. The key stays in page memory;
   it is not saved in browser storage or included in the participant link.
3. Copy the private URL or use its WhatsApp share button to send it directly
   to the organizer. Anyone who obtains the URL can use it, so do not post or
   forward it publicly.
4. The participant opens the link on their phone, selects their language,
   checks the consent box, grants browser GPS permission, and taps **Start**.
   The page provides a visible **Stop sharing** control. Phone browsers require
   HTTPS outside localhost. Screen lock/backgrounding can pause GPS; Wake Lock
   is best-effort, not a continuity guarantee.

Only the latest point is held in Redis, with a 90-second expiry refreshed by
updates; no route history is recorded. Stop and staff revocation delete the
current point. The staff panel refreshes every 10 seconds. Link possession is
the only authorization in this demo: there is no staff login, role-based
access, SMS sender, phone-number verification, or abuse throttling. Do not
expose it publicly or use it for operational dispatch until those controls,
HTTPS, and an approved privacy/security review are in place.

The browser map also works as a text list. Start and destination can be selected
on the map or entered in labelled coordinate fields. “Listen to instructions”
uses browser speech synthesis; microphone commands and pandal-name dictation
use browser speech recognition in Kannada, English, or Hindi when supported.
The dictation panel keeps the transcript separate from the form, lets the user
edit it, optionally sends it to Gemini for translation into the selected app
language, and requires an explicit apply action before changing the pandal name.
Replacing an existing name requires confirmation. Speech is always optional:
microphone use and sending text to Gemini require an unchecked-by-default consent
checkbox. Browser speech recognition may process audio through the browser's
speech service; the app does not store recordings. Translation sends the
reviewed transcript text to Google's Gemini API; without a server-side key,
transcription and applying the original text still work. Map, keyboard and text
entry remain available. Phone microphone access requires HTTPS; localhost is
allowed during development.
The map's text alternative includes route endpoints, distance, named road steps,
and coordinate samples for non-point features.

## Police field-operations demonstration

The field-operations panel adds pandal surveys and station-scoped numbers
(`SMG-{STATION_CODE}-{sequence}`), suggested A/B/C sensitivity with officer
confirmation, land/dispute checks, immersion-wave counts, four department
clearance lanes, a consolidated NOC QR, GPS/photo unregistered-spot reports,
snapped procession monitoring, religious-site proximity warnings, the 10 PM
DJ cutoff monitor, SOS incidents, and manually entered force dispatch. The
backend uses PostGIS for spatial checks and MinIO for field photos. Automatic
police jurisdiction assignment is not available because no verified jurisdiction
boundary dataset is configured; staff must enter the station code.

The category thresholds in this prototype (crowd, past incidents, and mapped
religious-site proximity) are suggestions only, not verified police policy.
OSM religious-site data may be incomplete and is not an authoritative quiet-zone
boundary. Clearances, force locations, and department actions are entered by
staff; they are not connected to MESCOM, Fire, municipal, or police systems.
The QR uses HMAC-SHA256 and requires a locally configured `NOC_SIGNING_SECRET`
of at least 32 characters. It is not an Ed25519 public-key certificate.

These endpoints and the field-operations UI currently have **no authentication
or role-based authorization**. They are for a local demonstration with
non-sensitive data only; do not expose them publicly or use them for real
dispatch or legal approvals. Phone-number/SMS verification is not implemented.
Knowing a phone number does not grant location access: existing location links
require explicit participant consent, browser GPS permission, and a manual
Start action. The simulation endpoints and the operational endpoints are
separate; operational demo entries are not covered by the simulation reset.

## Design choices and limits

- **OSRM over openrouteservice:** OSRM makes this demonstration keyless and
  easy to run; openrouteservice offers more controls but requires a managed API
  key and introduces quota/secret handling. The public OSRM demo service has
  usage limits and is not a production SLA.
- **Overpass plus explicit cache labels:** live place data avoids invented map
  fixtures; Redis caches a successful response for five minutes, with seeded
  OSM records as a last-resort fallback. If neither exists, the API returns an
  error rather than a success-shaped empty map.
- **PostGIS for proximity checks:** route/feature distances are calculated
  server-side in metres. The off-route threshold is 50 m. A missing verified
  hazard dataset produces “unknown/not certified safe,” not a safe result.
- **Separate simulation ledger:** `simulation_runs` and `simulation_pings`
  require `is_simulation = true`; reset deletes from those rows only and clears
  any legacy simulation-only GIS features. Operational records are not modeled
  in this starter.
- **Kannada voice support is browser-dependent:** Speech Synthesis and Web
  Speech Recognition coverage varies by browser/device and language pack. The
  app requests `kn-IN`, `en-IN`, or `hi-IN`; it does not bundle prerecorded
  clips or promise offline speech recognition.
- **Gemini for optional translation:** browser speech recognition provides the
  original-language transcript; Gemini translates only after the user reviews
  the transcript and requests translation. The API key stays in the backend
  environment (`GEMINI_API_KEY`), not frontend code. Add a newly rotated key to
  the local `.env` file; never commit it. The unauthenticated translation
  endpoint is for local demonstration only and needs authentication, abuse
  controls, and an approved data-handling review before public deployment.
  Browser recognition was chosen over sending microphone audio to a cloud
  speech model: it keeps this app's AI request limited to the reviewed text,
  although the browser's own speech provider may process audio. Spoken
  language is selected manually (Kannada, English, or Hindi); automatic language
  detection is not implemented.
- **No KGIS police boundary layer is configured:** the pasted plan did not
  include a verified Shivamogga police-jurisdiction service URL. The map does
  not guess one or show fictional boundaries. Add that layer only after the
  authoritative KSRSAC endpoint and reuse terms are confirmed.
- **Demo deployment only:** Compose runs one API process; WebSocket alerts are
  in-process, not cross-worker. There is no user authentication, production
  authorization, HTTPS termination, or official MESCOM hazard ingestion.
  Do not expose these endpoints publicly or use them for live dispatch.

## Services

| Service | Purpose | Local address |
| --- | --- | --- |
| `web` + `nginx` | React map and same-origin API/WebSocket proxy | <http://localhost> |
| `api` | FastAPI GIS and simulation services | <http://localhost:8000/docs> |
| `db` | PostgreSQL + PostGIS spatial operations | `localhost:5432` |
| `redis` | Short-lived GIS cache and participant tracking state | Internal to Compose |
| `minio` | S3-compatible object storage (not yet used by this flow) | <http://localhost:9001> |

Compose uses Chainguard's packaged MinIO image because the previous
`quay.io/minio/minio` reference returned HTTP 401 during anonymous pulls. The
S3 endpoint, credentials, data volume, and console configuration remain the
same.

Credentials in `.env.example` are for local development only. Replace them
before exposing any service outside your machine.

## Run API tests

```powershell
python -m pip install -r apps/api/requirements.txt
python -m pytest
```
