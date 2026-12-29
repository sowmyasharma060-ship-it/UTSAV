#!/usr/bin/env bash
set -euo pipefail

# Always run from the repository root (folder containing this script)
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_DIR"

echo "========================================================"
echo "  UTSAV — Shivamogga District Police Festival Platform"
echo "========================================================"
echo ""

# 1. Check Docker CLI
if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: Docker is not installed."
  echo "Please install Docker Desktop from: https://www.docker.com/products/docker-desktop/"
  read -r -p "Press Enter to exit..."
  exit 1
fi

# 2. Start Docker Desktop if daemon is not running
if ! docker info >/dev/null 2>&1; then
  echo "Starting Docker Desktop..."
  open -a Docker
  echo -n "Waiting for Docker to be ready"
  for _ in $(seq 1 45); do
    if docker info >/dev/null 2>&1; then
      echo " [OK]"
      break
    fi
    echo -n "."
    sleep 2
  done
  if ! docker info >/dev/null 2>&1; then
    echo ""
    echo "ERROR: Docker Desktop did not start in time. Open Docker Desktop manually and retry."
    read -r -p "Press Enter to exit..."
    exit 1
  fi
fi

# 3. Create .env with strong random local secrets if missing
if [ ! -f ".env" ]; then
  echo "Creating .env from .env.example with local random secrets..."
  cp .env.example .env
  rand_secret() {
    if command -v python3 >/dev/null 2>&1; then
      python3 -c "import secrets; print(secrets.token_urlsafe(36))"
    elif command -v openssl >/dev/null 2>&1; then
      openssl rand -base64 36 | tr -d '\n/+' | cut -c1-48
    else
      date +%s%N | shasum -a 256 | awk '{print $1}'
    fi
  }
  S1="$(rand_secret)"
  S2="$(rand_secret)"
  S3="$(rand_secret)"
  sed -i '' "s|^TRACKING_ADMIN_TOKEN=$|TRACKING_ADMIN_TOKEN=${S1}|" .env
  sed -i '' "s|^NOC_SIGNING_SECRET=$|NOC_SIGNING_SECRET=${S2}|" .env
  sed -i '' "s|^AUTH_SESSION_SECRET=$|AUTH_SESSION_SECRET=${S3}|" .env
fi

# 4. Build & start all services (db, redis, minio, api, web, nginx)
echo ""
echo "Starting Utsav stack (database, Redis, MinIO, FastAPI, React, Nginx)..."
docker compose --env-file .env -f infra/docker-compose.yml up --build -d

# 5. Wait for API & Web to respond
echo -n "Waiting for application health check"
READY=0
for _ in $(seq 1 45); do
  if curl -sf http://localhost/api/health >/dev/null 2>&1 && curl -sf http://localhost/ >/dev/null 2>&1; then
    READY=1
    echo " [OK]"
    break
  fi
  echo -n "."
  sleep 2
done

if [ "$READY" -ne 1 ]; then
  echo ""
  echo "WARNING: Services started, but health check timed out. Check logs with:"
  echo "  docker compose --env-file .env -f infra/docker-compose.yml logs -f api"
fi

echo ""
echo "========================================================"
echo "  UTSAV is running!"
echo "  Web App  : http://localhost"
echo "  API Docs : http://localhost:8000/docs"
echo ""
echo "  Demo Logins:"
echo "    Admin     : admin@shivamoggapolice.demo / Admin@2026!"
echo "    Officer   : officer@shivamoggapolice.demo / Officer@2026!"
echo "    Organiser : organiser@ganapathi.demo / Organiser@2026!"
echo "========================================================"

# 6. Open browser automatically
open "http://localhost" >/dev/null 2>&1 || true

echo ""
read -r -p "Press Enter to close this window (Utsav stays running in the background)..."
