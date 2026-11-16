@echo off
title BlipBlop
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & pause & exit /b 1)
if not exist node_modules (
  echo First run: installing...
  call npm install || (pause & exit /b 1)
)
node --env-file-if-exists=.env server.mjs --open
pause
