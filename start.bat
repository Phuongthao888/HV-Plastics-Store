@echo off
chcp 65001 >nul
title HV Plastics Store
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Hay tai va cai dat tu https://nodejs.org ^(ban LTS^), sau do chay lai file nay.
  start "" https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules\xlsx" (
  echo Dang cai dat thu vien lan dau...
  call npm install
  if errorlevel 1 (
    echo Cai dat that bai. Kiem tra ket noi mang roi thu lai.
    pause
    exit /b 1
  )
)

if "%PORT%"=="" set PORT=3000
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%PORT%"
echo Dang chay HV Plastics Store. Giu cua so nay mo trong khi su dung, dong cua so de tat.
node server.js
pause
