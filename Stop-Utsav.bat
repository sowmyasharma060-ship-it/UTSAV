@echo off
cd /d "%~dp0"
echo Stopping UTSAV Docker stack...
docker compose --env-file .env -f infra/docker-compose.yml down
echo All UTSAV services stopped.
pause
