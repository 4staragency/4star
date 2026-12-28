@echo off
chcp 65001 >nul
title 4STAR Uzaktan Erisim
rem 2026-12-28 - 4STAR kendi cloudflared kopyasini kullanir (tools\cloudflared). Yerel siteyi (3200) gecici bir
rem https adresiyle baska agdan gostermek icin. Canli site zaten https://4staresports.com adresinde.
if not exist "%~dp0tools\cloudflared\cloudflared.exe" (
  echo tools\cloudflared\cloudflared.exe yok. Indirin: https://github.com/cloudflare/cloudflared/releases
  pause
  exit /b 1
)
echo Once BASLAT.bat acik olmali (site 3200).
echo Asagida cikan https://....trycloudflare.com adresi gecici adrestir. Pencere kapanirsa calismaz, her acilista DEGISIR.
"%~dp0tools\cloudflared\cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:3200
