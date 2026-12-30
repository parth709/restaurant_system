@echo off
title Restaurant system
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is missing. Install it from nodejs.org, then open this file again. & pause & exit /b 1)
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:4000/staff"
node server.js
pause
