@echo off
title OBS bridge (scoreboard to OBS) - keep open
cd /d %~dp0obs-bridge
if not exist node_modules (
  echo Installing once...
  call npm install --no-audit --no-fund
)
node src\index.js
pause
