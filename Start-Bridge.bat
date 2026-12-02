@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Fotobooth Studio Bridge
cd /d "%~dp0"
set "ROOT=%~dp0"

REM ===== 1) Bản cài đặt: có FotoboothBridge.exe cạnh file này =====
if exist "%ROOT%FotoboothBridge.exe" (
  call :firewall
  call :tls
  call :openbrowser
  "%ROOT%FotoboothBridge.exe"
  goto :end
)

REM ===== 2) Chạy từ mã nguồn (Python) =====
set "BR=%ROOT%bridge"
if not exist "%BR%\fotobooth\app.py" (
  echo [LOI] Khong thay thu muc bridge\. Hay chay file nay tu thu muc goc cua Fotobooth Studio.
  pause & exit /b 1
)
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo [LOI] Chua cai Python 3.11 tro len. Dang mo trang tai Python...
  start "" https://www.python.org/downloads/windows/
  pause & exit /b 1
)
if not exist "%BR%\.venv\Scripts\python.exe" (
  echo Tao moi truong Python lan dau...
  %PY% -m venv "%BR%\.venv" || ( echo [LOI] Khong tao duoc venv & pause & exit /b 1 )
)
fc /b "%BR%\requirements.txt" "%BR%\.venv\requirements.installed" >nul 2>nul
if errorlevel 1 (
  echo Cai thu vien Python ^(can Internet, chi lan dau^)...
  "%BR%\.venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r "%BR%\requirements.txt" || ( echo [LOI] Cai thu vien that bai & pause & exit /b 1 )
  copy /y "%BR%\requirements.txt" "%BR%\.venv\requirements.installed" >nul
)
if not exist "%BR%\.env" if exist "%ROOT%.env.example" copy "%ROOT%.env.example" "%BR%\.env" >nul

if not exist "%ROOT%web\dist\index.html" (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo [CANH BAO] Chua co web\dist va may khong co Node.js nen khong build duoc giao dien. API van chay.
  ) else (
    echo Build giao dien web lan dau...
    pushd "%ROOT%web" & call npm ci --no-audit --no-fund & call npm run build & popd
  )
)

call :firewall
call :tls
call :openbrowser
cd /d "%BR%"
".venv\Scripts\python.exe" -m fotobooth
goto :end

:firewall
netsh advfirewall firewall show rule name="Fotobooth Bridge" >nul 2>nul
if errorlevel 1 (
  echo Lan dau: Windows se hoi quyen Administrator de mo cong cho iPad/iPhone trong LAN...
  powershell -NoProfile -Command "Start-Process -FilePath '%ROOT%tools\Open-Firewall.bat' -Verb RunAs -Wait" 2>nul
)
exit /b 0

:tls
REM Co chung chi (tools\Enable-HTTPS.bat) -> bat HTTPS/WSS cong 8443
if exist "%ROOT%data\tls\server.crt" if not defined FB_TLS_CERT (
  set "FB_TLS_CERT=%ROOT%data\tls\server.crt"
  set "FB_TLS_KEY=%ROOT%data\tls\server.key"
  if not defined FB_PORT set "FB_PORT=8443"
)
exit /b 0

:openbrowser
set "SCHEME=http" & set "HOSTN=127.0.0.1"
if defined FB_TLS_CERT ( set "SCHEME=https" & set "HOSTN=localhost" )
set "P=8080"
if defined FB_PORT set "P=%FB_PORT%"
start "" "%SCHEME%://%HOSTN%:%P%"
exit /b 0

:end
echo.
echo Bridge da dung. Nhan phim bat ky de dong.
pause >nul
