@echo off
chcp 65001 >nul
title 4STAR Uzaktan Erisim
echo Once BASLAT.bat acik olmali (sunucu 5100 + panel 3100).
echo Araci (3190) aciliyor...
start "4STAR uzak araci" cmd /k "node "%~dp0tools\uzak-erisim\proxy.js""
timeout /t 2 >nul
echo Cloudflare tuneli aciliyor. Asagida cikan https://....trycloudflare.com adresi uzaktan giris adresidir.
echo Bu pencere kapanirsa adres calismaz. Her acilista adres DEGISIR.
"C:\Users\COMPUTER\Desktop\R7 GAMES 4\fullproject\tools\tunnel\cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:3190
