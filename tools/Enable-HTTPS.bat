@echo off
setlocal EnableExtensions
chcp 65001 >nul
REM Tao chung chi cuc bo (CA + server) cho HTTPS/WSS trong LAN va cai CA vao Windows. Can quyen Administrator.
set "ROOT=%~dp0..\"
net session >nul 2>nul
if errorlevel 1 ( echo Can chay bang "Run as administrator". & pause & exit /b 1 )
if exist "%ROOT%FotoboothBridge.exe" goto packaged
if exist "%ROOT%bridge\.venv\Scripts\python.exe" goto source
echo Hay chay Start-Bridge.bat mot lan de cai moi truong truoc.
pause & exit /b 1

:packaged
"%ROOT%FotoboothBridge.exe" --make-cert --out "%ROOT%data\tls"
goto after

:source
pushd "%ROOT%bridge"
".venv\Scripts\python.exe" -m fotobooth.tools.make_cert --out "%ROOT%data\tls"
popd

:after
if errorlevel 1 ( echo [LOI] Khong tao duoc chung chi & pause & exit /b 1 )
certutil -addstore -f Root "%ROOT%data\tls\ca.crt" >nul && echo Da cai CA vao may nay.
echo.
echo Khoi dong lai Start-Bridge.bat: Bridge se chay HTTPS tai cong 8443.
echo Voi iPad/iPhone: gui file data\tls\ca.crt sang thiet bi (AirDrop/email), cai ho so, roi vao
echo Settings ^> General ^> About ^> Certificate Trust Settings va bat tin cay cho "Fotobooth Studio Local CA".
pause
