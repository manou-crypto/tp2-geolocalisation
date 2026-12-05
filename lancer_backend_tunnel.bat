@echo off
chcp 65001 >nul
setlocal
title TP 2 - Tunnel HTTPS Cloudflare

set "BACKEND_DIR=%~dp0backend"
set "UVICORN_EXE=%BACKEND_DIR%\.venv\Scripts\uvicorn.exe"

if not exist "%UVICORN_EXE%" (
    echo [ERREUR] Environnement virtuel introuvable : "%UVICORN_EXE%"
    echo Verifiez que backend\.venv est bien installe.
    pause
    exit /b 1
)

set "CF_EXE="
for /f "delims=" %%I in ('where cloudflared 2^>nul') do if not defined CF_EXE set "CF_EXE=%%I"
if not defined CF_EXE if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" set "CF_EXE=C:\Program Files (x86)\cloudflared\cloudflared.exe"
if not defined CF_EXE if exist "C:\Program Files\cloudflared\cloudflared.exe" set "CF_EXE=C:\Program Files\cloudflared\cloudflared.exe"
if not defined CF_EXE if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe" set "CF_EXE=%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe"

if not defined CF_EXE (
    echo [ERREUR] cloudflared est introuvable.
    echo Installez-le avec : winget install --id Cloudflare.cloudflared -e
    pause
    exit /b 1
)

echo ============================================================================
echo  TP 2 - Suivi GPS Temps Reel (Backend FastAPI + Tunnel HTTPS Cloudflare)
echo ============================================================================
echo.
echo [1/2] Demarrage du backend Python FastAPI dans une nouvelle fenetre...
start "TP 2 - Backend FastAPI (port 8000)" /D "%BACKEND_DIR%" cmd /k ".\.venv\Scripts\uvicorn.exe main:app --host 0.0.0.0 --port 8000"

timeout /t 2 /nobreak >nul

echo [2/2] Ouverture du tunnel HTTPS Cloudflare vers http://127.0.0.1:8000...
echo.
echo  -^> Copiez l'URL "https://....trycloudflare.com" qui va s'afficher ci-dessous.
echo  -^> Collez-la dans le bouton "Configurer" sur :
echo     https://tp2-geolocalisation.vercel.app
echo  -^> Gardez les deux fenetres ouvertes pendant vos tests (PC + smartphone).
echo.

"%CF_EXE%" tunnel --url http://127.0.0.1:8000

echo.
echo Le tunnel Cloudflare s'est arrete.
pause
