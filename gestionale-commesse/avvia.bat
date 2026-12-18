@echo off
chcp 65001 >nul
title Gestionale commesse
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js non e' installato.
  echo  Scaricalo da https://nodejs.org ^(versione LTS^), installalo e riapri questo file.
  echo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo  Primo avvio: installo i componenti, serve internet per qualche minuto...
  call npm install --omit=dev
  if errorlevel 1 ( echo  Installazione non riuscita. & pause & exit /b 1 )
)
set APRI_BROWSER=1
node --disable-warning=ExperimentalWarning src\server.js
pause
