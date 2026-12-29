@echo off
setlocal enabledelayedexpansion
title UTSAV - Shivamogga District Police Festival Platform

REM Always run from repository root (folder containing this script)
cd /d "%~dp0"

cls
echo ============================================================
echo   UTSAV - Shivamogga District Police Festival Platform
echo   One-Click Windows Setup and Launcher
echo ============================================================
echo.
echo   Web App URL (will open automatically when ready):
echo     http://localhost
echo   API Docs URL:
echo     http://localhost:8000/docs
echo.
echo ------------------------------------------------------------

REM 1. Check if Docker Desktop CLI is installed
where docker >nul 2>nul
if errorlevel 1 (
    echo [!] Docker Desktop is NOT installed on this PC.
    echo.
    where winget >nul 2>nul
    if not errorlevel 1 (
        echo Would you like to install Docker Desktop automatically now using winget?
        set /p INSTALL_DOCKER="Type Y to install automatically, or N for manual link [Y/N]: "
        if /i "!INSTALL_DOCKER!"=="Y" (
            echo.
            echo Installing Docker Desktop... Follow any Windows prompts.
            winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
            echo.
            echo IMPORTANT: After Docker Desktop finishes installing:
            echo   1. Restart Windows if prompted ^(or enable WSL 2 via: wsl --install^).
            echo   2. Open Docker Desktop once and accept the terms.
            echo   3. Wait until the engine status says "Running".
            echo   4. Double-click Start-Utsav.bat again!
            pause
            exit /b 0
        )
    )
    echo.
    echo Manual Setup Steps for a New Windows PC:
    echo   1. Download Docker Desktop: https://www.docker.com/products/docker-desktop/
    echo   2. Run the installer and keep "Use WSL 2 instead of Hyper-V" checked.
    echo   3. If Windows asks to enable WSL 2, open PowerShell as Admin and run:
    echo        wsl --install
    echo      Then restart your PC.
    echo   4. Open Docker Desktop once, accept terms, and wait until it says "Running".
    echo   5. Double-click Start-Utsav.bat again!
    echo.
    pause
    exit /b 1
)

REM 2. Check if Docker Desktop engine is currently running
docker info >nul 2>nul
if errorlevel 1 (
    echo [!] Docker is installed, but Docker Desktop is NOT open/running yet.
    echo     Attempting to launch Docker Desktop automatically...
    if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
        start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
    ) else if exist "%LOCALAPPDATA%\Programs\Docker\Docker\Docker Desktop.exe" (
        start "" "%LOCALAPPDATA%\Programs\Docker\Docker\Docker Desktop.exe"
    ) else (
        echo.
        echo     Could not find Docker Desktop.exe automatically.
        echo     Please open "Docker Desktop" from the Windows Start Menu.
    )
    echo.
    echo     Waiting for Docker Engine ^(first launch can take 1-2 minutes^)...
    set /a TRIES=0
    :wait_docker
    set /a TRIES+=1
    docker info >nul 2>nul
    if not errorlevel 1 goto docker_ready
    if !TRIES! GEQ 60 (
        echo.
        echo.
        echo [X] Docker Desktop did not become ready within 2 minutes.
        echo.
        echo Troubleshooting checklist:
        echo   - Open Docker Desktop manually from the Start Menu.
        echo   - Accept the license agreement if it is your first launch.
        echo   - Wait until the bottom-left status turns green ^("Engine running"^).
        echo   - If you see a WSL 2 error, run PowerShell as Admin:  wsl --install
        echo   - If you see a Virtualization error, enable Virtualization ^(VT-x/SVM^) in BIOS.
        echo   - Then double-click Start-Utsav.bat again.
        echo.
        pause
        exit /b 1
    )
    <nul set /p=.
    timeout /t 2 /nobreak >nul
    goto wait_docker
)

:docker_ready
echo [OK] Docker Engine is running.

REM 3. Check if port 80 is already used by another Windows service (e.g., IIS)
powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 80 -State Listen -ErrorAction SilentlyContinue; if ($c) { $p = Get-Process -Id $c[0].OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -notmatch 'docker|vpnkit|wsl') { Write-Host ('[!] WARNING: Port 80 is already in use by: ' + $p.ProcessName + ' (PID ' + $p.Id + ').'); Write-Host '    If startup fails, close that app or stop IIS (net stop w3svc as Admin).' } }"

REM 4. Create .env with strong random local secrets if missing
if not exist ".env" (
    echo [..] First-time setup: creating .env with random local secrets...
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "$content = Get-Content '.env.example' -Raw; " ^
      "function New-Secret { $b = New-Object byte[] 36; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b).Replace('+','-').Replace('/','_').TrimEnd('=') }; " ^
      "$content = [regex]::Replace($content, '(?m)^TRACKING_ADMIN_TOKEN=$', 'TRACKING_ADMIN_TOKEN=' + (New-Secret)); " ^
      "$content = [regex]::Replace($content, '(?m)^NOC_SIGNING_SECRET=$', 'NOC_SIGNING_SECRET=' + (New-Secret)); " ^
      "$content = [regex]::Replace($content, '(?m)^AUTH_SESSION_SECRET=$', 'AUTH_SESSION_SECRET=' + (New-Secret)); " ^
      "Set-Content -Path '.env' -Value $content -NoNewline -Encoding UTF8"
    if errorlevel 1 (
        echo [X] Failed to create .env file. Ensure .env.example exists in this folder.
        pause
        exit /b 1
    )
    echo [OK] Created .env safely.
) else (
    echo [OK] Existing .env found.
)

REM 5. Build and start all services (db, redis, minio, api, web, nginx)
echo.
echo [..] Starting UTSAV services (PostGIS, Redis, MinIO, FastAPI, React, Nginx)...
echo      NOTE: On a brand-new PC, the first run downloads Docker images and
echo            packages (internet required; may take 2-5 minutes).
echo.
docker compose --env-file .env -f infra/docker-compose.yml up --build -d
if errorlevel 1 (
    echo.
    echo [X] Failed to start UTSAV containers.
    echo.
    echo Common fixes on a new Windows machine:
    echo   1. Check your internet connection ^(needed on first run to download images^).
    echo   2. Make sure port 80, 5432, 8000, and 9000-9001 are not blocked by another app.
    echo   3. Check logs by running:
    echo        docker compose --env-file .env -f infra/docker-compose.yml logs
    echo.
    pause
    exit /b 1
)

REM 6. Wait for Web & API health checks
echo.
<nul set /p="[..] Waiting for web app and API to respond"
set /a HTRIES=0
:wait_health
set /a HTRIES+=1
powershell -NoProfile -Command "try { $a = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://localhost/api/health'; $w = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://localhost/'; if ($a.StatusCode -eq 200 -and $w.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 goto app_ready
if !HTRIES! GEQ 60 (
    echo.
    echo.
    echo [!] Containers started, but the health check did not finish in 2 minutes.
    echo     Wait 30 seconds and try opening:  http://localhost
    echo     To inspect errors, run:
    echo       docker compose --env-file .env -f infra/docker-compose.yml logs -f api
    goto show_info
)
<nul set /p=.
timeout /t 2 /nobreak >nul
goto wait_health

:app_ready
echo  [OK]

:show_info
REM Detect local Wi-Fi/LAN IPv4 address for testing on phones in same network
set "LAN_IP="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|Loopback|Docker|WSL' } | Select-Object -First 1 -ExpandProperty IPAddress)" 2^>nul`) do set "LAN_IP=%%i"

echo.
echo ============================================================
echo   UTSAV IS LIVE AND READY!
echo ============================================================
echo.
echo   OPEN IN BROWSER (this PC):
echo     Web App         : http://localhost
echo     API Docs        : http://localhost:8000/docs
echo     MinIO Storage   : http://localhost:9001
echo.
if defined LAN_IP (
echo   SAME WI-FI / PHONE PREVIEW:
echo     http://!LAN_IP!
echo     ^(Note: phones need HTTPS for live GPS/camera outside localhost^)
echo.
)
echo   DEMO LOGIN ACCOUNTS:
echo     Admin     : admin@shivamoggapolice.demo  /  Admin@2026!
echo     Officer   : officer@shivamoggapolice.demo / Officer@2026!
echo     Organiser : organiser@ganapathi.demo     /  Organiser@2026!
echo.
echo   TO STOP ALL SERVICES LATER:
echo     Double-click Stop-Utsav.bat
echo ============================================================
echo.

REM 7. Open default browser automatically
start "" "http://localhost"

echo Keep or close this window - UTSAV continues running in Docker.
pause
