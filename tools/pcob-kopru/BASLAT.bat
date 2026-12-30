@echo off
chcp 65001 >nul
title 4STAR PCOB Koprusu
cd /d "%~dp0"
rem 2026-12-31 - PCOB verisini anahtarla koruyup Cloudflare ile 4STAR sunucusuna acar.

set "NODE="
where node >nul 2>nul && set "NODE=node"
if not defined NODE if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
if not defined NODE if exist "%~dp0..\ObToolsNew\node.exe" set "NODE=%~dp0..\ObToolsNew\node.exe"
if not defined NODE (
  echo Node bulunamadi. Bu klasoru PCOB klasorunde ObToolsNew klasorunun YANINA koyun.
  pause
  exit /b 1
)
if not exist "%~dp0cloudflared.exe" (
  echo cloudflared.exe bu klasorde yok.
  pause
  exit /b 1
)

echo.
echo  1) PCOB acik olmali, oyunda "API Enable" basilmali.
echo  2) ObToolsNew\launch.bat yonetici olarak calisiyor olmali.
echo.
start "4STAR PCOB Koprusu - ANAHTAR" "%NODE%" "%~dp0kopru.js"
timeout /t 2 >nul
echo  Asagida https://....trycloudflare.com ile baslayan adres cikacak.
echo  O adresi ve diger penceredeki KOPRU ANAHTARINI 4STAR paneline (Sistem ^> PCOB) girin.
echo  Adres her acilista DEGISIR; bu pencere kapanirsa baglanti kesilir.
echo.
"%~dp0cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:10087
pause
