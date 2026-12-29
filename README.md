# Shivamogga Event Safety Platform

A local-first starter for festival operations: FastAPI, PostGIS, Redis, MinIO,
React, and Nginx, orchestrated with Docker Compose.

## Start the stack

Requirements: Docker Desktop with Compose v2.

```powershell
Copy-Item .env.example .env
docker compose -f infra/docker-compose.yml up --build -d
```

Open the React starter at <http://localhost>. The API health check is at
<http://localhost:8000/ready>, and its interactive documentation is at
<http://localhost:8000/docs>. MinIO's local console is at
<http://localhost:9001>.

Seed hospitals and police facilities from OpenStreetMap, plus a clearly marked
demonstration MESCOM wire hazard:

```powershell
docker compose -f infra/docker-compose.yml exec -e PYTHONPATH=/app api python /scripts/seed_gis.py
```

The seeder queries Overpass for features within 20 km of Shivamogga city centre.
Network access to Overpass is required. OpenStreetMap data is © OpenStreetMap
contributors and is available under the Open Database License; retain
attribution when displaying or redistributing it. The sample wire hazard is
synthetic and must not be treated as a real report.

## Services

| Service | Purpose | Local address |
| --- | --- | --- |
| `web` + `nginx` | React development server behind Nginx | <http://localhost> |
| `api` | FastAPI service | <http://localhost:8000/docs> |
| `db` | PostgreSQL with PostGIS | `localhost:5432` |
| `redis` | Cache and transient state | Internal to Compose |
| `minio` | S3-compatible object storage | <http://localhost:9001> |

Credentials in `.env.example` are for local development only. Replace them
before exposing any service outside your machine. This starter is not yet
configured for production, public deployment, or HTTPS.

## Run API tests

```powershell
python -m pip install -r apps/api/requirements.txt
python -m pytest
```
