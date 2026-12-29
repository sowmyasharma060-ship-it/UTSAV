@echo off
setlocal enabledelayedexpansion

REM Always run from repository root (folder containing this script)
cd /d "%~dp0"

echo ========================================================
echo   UTSAV - Shivamogga District Police Festival Platform
echo ========================================================
echo.

REM 1. Check Docker CLI
where docker >nul 2>nul
if errorlevel 1 (
    echo ERROR: Docker is not installed or not in PATH.
    echo Please install Docker Desktop: https://www.docker.com/products/docker-desktop/
    pause
    exit /b 1
)

REM 2. Start Docker Desktop if daemon is not running
docker info >nul 2>nul
if errorlevel 1 (
    echo Starting Docker Desktop...
    if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
        start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
    ) else (
        echo Please launch Docker Desktop manually and press any key to continue...
        pause >nul
    )
    set /a TRIES=0
    :wait_docker
    set /a TRIES+=1
    docker info >nul 2>nul
    if not errorlevel 1 goto docker_ready
    if !TRIES! GEQ 45 (
        echo.
        echo ERROR: Docker Desktop did not start in time. Open it manually and retry.
        pause
        exit /b 1
    )
    <nul set /p=.
    timeout /t 2 /nobreak >nul
    goto wait_docker
)

:docker_ready
echo Docker is ready.

REM 3. Create .env with strong random local secrets if missing
if not exist ".env" (
    echo Creating .env from .env.example with local random secrets...
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "$content = Get-Content '.env.example' -Raw; " ^
      "function New-Secret { $b = New-Object byte[] 36; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b).Replace('+','-').Replace('/','_').TrimEnd('=') }; " ^
      "$content = [regex]::Replace($content, '(?m)^TRACKING_ADMIN_TOKEN=$', 'TRACKING_ADMIN_TOKEN=' + (New-Secret)); " ^
      "$content = [regex]::Replace($content, '(?m)^NOC_SIGNING_SECRET=$', 'NOC_SIGNING_SECRET=' + (New-Secret)); " ^
      "$content = [regex]::Replace($content, '(?m)^AUTH_SESSION_SECRET=$', 'AUTH_SESSION_SECRET=' + (New-Secret)); " ^
      "Set-Content -Path '.env' -Value $content -NoNewline -Encoding UTF8"
)

REM 4. Build and start all services (db, redis, minio, api, web, nginx)
echo.
echo Starting Utsav stack (database, Redis, MinIO, FastAPI, React, Nginx)...
docker compose --env-file .env -f infra/docker-compose.yml up --build -d
if errorlevel 1 (
    echo ERROR: Failed to start Docker Compose stack.
    pause
    exit /b 1
)

REM 5. Wait for API & Web to respond
echo Waiting for application health check...
set /a HTRIES=0
:wait_health
set /a HTRIES+=1
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://localhost/api/health'; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 goto app_ready
if !HTRIES! GEQ 45 (
    echo.
    echo WARNING: Health check timed out. Check logs with:
    echo   docker compose --env-file .env -f infra/docker-compose.yml logs -f api
    goto show_info
)
<nul set /p=.
timeout /t 2 /nobreak >nul
goto wait_health

:app_ready
echo.
echo Application is healthy!

:show_info
echo.
echo ========================================================
echo   UTSAV is running!
echo   Web App  : http://localhost
echo   API Docs : http://localhost:8000/docs
echo.
echo   Demo Logins:
echo     Admin     : admin@shivamoggapolice.demo / Admin@2026!
echo     Officer   : officer@shivamoggapolice.demo / Officer@2026!
echo     Organiser : organiser@ganapathi.demo / Organiser@2026!
echo ========================================================
echo.

REM 6. Open default browser automatically
start "" "http://localhost"

echo You can close this window - UTSAV will keep running in the background.
pause
