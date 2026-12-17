@echo off
title musica.
cd /d "%~dp0"
start "" http://localhost:3333
node server/index.js
pause
