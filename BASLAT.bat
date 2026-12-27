@echo off
chcp 65001 >nul
title 4STAR Yayin Motoru
echo 4STAR sunucu (5100), yayin paneli (3100), site (3200) ve site paneli (3300) baslatiliyor...
start "4STAR sunucu" cmd /k "cd /d %~dp0backend && node server.js"
start "4STAR panel" cmd /k "cd /d %~dp0frontend && npm run dev"
start "4STAR site" cmd /k "cd /d %~dp0site && npm run dev"
start "4STAR site paneli" cmd /k "cd /d %~dp0site-panel && npm run dev"
timeout /t 8 >nul
start "" http://localhost:3100/giris
