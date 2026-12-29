#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_DIR"

echo "Stopping UTSAV Docker stack..."
docker compose --env-file .env -f infra/docker-compose.yml down
echo "All UTSAV services stopped."
read -r -p "Press Enter to close..."
