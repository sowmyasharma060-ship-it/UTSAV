@echo off
setlocal enabledelayedexpansion
title UTSAV Online - Public HTTPS Launcher (Cloudflare Tunnel)

REM Always run from repository root (folder containing this script)
cd /d "%~dp0"

cls
echo ============================================================
echo   UTSAV - One-Click Public HTTPS Launcher (Windows)
echo   Starts Docker Stack + Cloudflare Quick Tunnel automatically
echo ============================================================
echo.

REM ------------------------------------------------------------
REM 1. Ensure Docker Desktop is installed and running
REM ------------------------------------------------------------
where docker >nul 2>nul
if errorlevel 1 (
    echo [!] Docker Desktop is NOT installed on this PC.
    where winget >nul 2>nul
    if not errorlevel 1 (
        set /p INSTALL_DOCKER="Install Docker Desktop automatically via winget? [Y/N]: "
        if /i "!INSTALL_DOCKER!"=="Y" (
            winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
            echo.
            echo After install: restart Windows if prompted, open Docker Desktop once,
            echo wait until it says "Running", then double-click Start-Utsav-Online.bat again.
            pause
            exit /b 0
        )
    )
    echo Download Docker Desktop: https://www.docker.com/products/docker-desktop/
    echo Enable WSL 2 ^(wsl --install in Admin PowerShell^), then re-run this file.
    pause
    exit /b 1
)

docker info >nul 2>nul
if errorlevel 1 (
    echo [!] Docker Desktop is not running yet. Launching automatically...
    if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
        start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
    ) else if exist "%LOCALAPPDATA%\Programs\Docker\Docker\Docker Desktop.exe" (
        start "" "%LOCALAPPDATA%\Programs\Docker\Docker\Docker Desktop.exe"
    )
    echo     Waiting for Docker Engine ^(may take 1-2 minutes^)...
    set /a TRIES=0
    :wait_docker
    set /a TRIES+=1
    docker info >nul 2>nul
    if not errorlevel 1 goto docker_ready
    if !TRIES! GEQ 60 (
        echo.
        echo [X] Docker Desktop did not start in time. Open it manually until it turns
        echo     green ^("Engine running"^), then re-run Start-Utsav-Online.bat.
        pause
        exit /b 1
    )
    <nul set /p=.
    timeout /t 2 /nobreak >nul
    goto wait_docker
)

:docker_ready
echo [OK] Docker Engine is running.

REM ------------------------------------------------------------
REM 2. Create .env with random local secrets if missing
REM ------------------------------------------------------------
if not exist ".env" (
    echo [..] Creating .env from .env.example with random local secrets...
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "$content = Get-Content '.env.example' -Raw; " ^
      "function New-Secret { $b = New-Object byte[] 36; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b).Replace('+','-').Replace('/','_').TrimEnd('=') }; " ^
      "$content = [regex]::Replace($content, '(?m)^TRACKING_ADMIN_TOKEN=$', 'TRACKING_ADMIN_TOKEN=' + (New-Secret)); " ^
      "$content = [regex]::Replace($content, '(?m)^NOC_SIGNING_SECRET=$', 'NOC_SIGNING_SECRET=' + (New-Secret)); " ^
      "$content = [regex]::Replace($content, '(?m)^AUTH_SESSION_SECRET=$', 'AUTH_SESSION_SECRET=' + (New-Secret)); " ^
      "Set-Content -Path '.env' -Value $content -NoNewline -Encoding UTF8"
    if errorlevel 1 (
        echo [X] Could not create .env file.
        pause
        exit /b 1
    )
    echo [OK] Created .env safely.
)

REM ------------------------------------------------------------
REM 3. Start UTSAV Docker Compose stack & wait for health
REM ------------------------------------------------------------
echo [..] Starting UTSAV services (first run downloads images, ~2-5 min)...
docker compose --env-file .env -f infra/docker-compose.yml up --build -d
if errorlevel 1 (
    echo [X] Failed to start Docker Compose stack. Check internet & port 80.
    pause
    exit /b 1
)

<nul set /p="[..] Waiting for http://localhost/api/health"
set /a HTRIES=0
:wait_health
set /a HTRIES+=1
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://localhost/api/health'; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 goto app_ready
if !HTRIES! GEQ 60 (
    echo.
    echo [!] Health check timed out. Check logs:
    echo     docker compose --env-file .env -f infra/docker-compose.yml logs -f api
    pause
    exit /b 1
)
<nul set /p=.
timeout /t 2 /nobreak >nul
goto wait_health

:app_ready
echo  [OK]

REM ------------------------------------------------------------
REM 4. Find or automatically install cloudflared (no account needed)
REM ------------------------------------------------------------
set "CF_EXE="
where cloudflared >nul 2>nul
if not errorlevel 1 (
    for /f "delims=" %%p in ('where cloudflared') do if not defined CF_EXE set "CF_EXE=%%p"
)
if not defined CF_EXE if exist "%~dp0tools\cloudflared.exe" set "CF_EXE=%~dp0tools\cloudflared.exe"
if not defined CF_EXE if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "CF_EXE=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
if not defined CF_EXE if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "CF_EXE=%ProgramFiles%\cloudflared\cloudflared.exe"

if not defined CF_EXE (
    echo.
    echo [..] cloudflared is not installed. Installing automatically...
    if not exist "%~dp0tools" mkdir "%~dp0tools"
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; " ^
      "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile '%~dp0tools\cloudflared.exe' -UseBasicParsing; exit 0 } catch { exit 1 }"
    if exist "%~dp0tools\cloudflared.exe" (
        set "CF_EXE=%~dp0tools\cloudflared.exe"
        echo [OK] Downloaded standalone cloudflared.exe to tools\cloudflared.exe
    ) else (
        where winget >nul 2>nul
        if not errorlevel 1 (
            winget install -e --id Cloudflare.cloudflared --accept-package-agreements --accept-source-agreements
            for /f "delims=" %%p in ('where cloudflared 2^>nul') do if not defined CF_EXE set "CF_EXE=%%p"
        )
    )
)

if not defined CF_EXE (
    echo [X] Could not install cloudflared automatically.
    echo     Download manually from: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
    echo     Your local app is still running at: http://localhost
    pause
    exit /b 1
)

echo [OK] Using cloudflared: !CF_EXE!

REM ------------------------------------------------------------
REM 5. Start Cloudflare Quick Tunnel & extract the live HTTPS URL
REM ------------------------------------------------------------
set "CF_LOG=%~dp0tools\cloudflared.log"
if not exist "%~dp0tools" mkdir "%~dp0tools"
if exist "!CF_LOG!" del /f /q "!CF_LOG!"

echo.
echo [..] Opening public HTTPS tunnel to http://localhost:80 ...
start "UTSAV Cloudflare Tunnel (Keep Open)" /min cmd /c ""!CF_EXE!" tunnel --no-autoupdate --url http://localhost:80 > "!CF_LOG!" 2>&1"

set "PUBLIC_URL="
<nul set /p="[..] Generating public HTTPS link"
for /l %%i in (1,1,30) do (
    if not defined PUBLIC_URL (
        for /f "usebackq delims=" %%u in (`powershell -NoProfile -Command "if (Test-Path '!CF_LOG!') { $m = Select-String -Path '!CF_LOG!' -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1; if ($m) { $m.Matches[0].Value } }" 2^>nul`) do set "PUBLIC_URL=%%u"
        if not defined PUBLIC_URL (
            <nul set /p=.
            timeout /t 1 /nobreak >nul
        )
    )
)
echo.

echo.
echo ============================================================
if defined PUBLIC_URL (
echo   UTSAV IS LIVE ON THE INTERNET!
echo.
echo   PUBLIC HTTPS LINK (Share with phones / judges / anyone):
echo     !PUBLIC_URL!
echo.
echo   LOCAL LINK (this PC):
echo     http://localhost
echo   API DOCS:
echo     http://localhost:8000/docs
echo.
echo   DEMO LOGIN ACCOUNTS:
echo     Admin     : admin@shivamoggapolice.demo  /  Admin@2026!
echo     Officer   : officer@shivamoggapolice.demo / Officer@2026!
echo     Organiser : organiser@ganapathi.demo     /  Organiser@2026!
echo.
echo   IMPORTANT:
echo     - Keep this PC awake and DO NOT close the minimized tunnel window.
echo     - Closing it stops the public link. Restarting generates a NEW link.
echo     - Run Stop-Utsav.bat to shut down Docker services later.
) else (
echo   [!] Tunnel started, check the minimized "UTSAV Cloudflare Tunnel" window
echo       for your https://....trycloudflare.com link (or inspect tools\cloudflared.log).
echo   Local app is ready at: http://localhost
)
echo ============================================================
echo.

if defined PUBLIC_URL start "" "!PUBLIC_URL!"
pause
