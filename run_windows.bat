@echo off
REM Chạy Fotobooth Studio (bridge + giao diện) trên Windows. Xem DEPLOYMENT.md.
cd /d %~dp0bridge
if not exist .venv ( py -3.12 -m venv .venv && .venv\Scripts\pip install -r requirements.txt )
set FB_CAMERA_DRIVER=%FB_CAMERA_DRIVER%
if "%FB_CAMERA_DRIVER%"=="" set FB_CAMERA_DRIVER=simulator
if "%FB_PRINTER_DRIVER%"=="" set FB_PRINTER_DRIVER=simulator
start "" http://127.0.0.1:8080
.venv\Scripts\python -m fotobooth
