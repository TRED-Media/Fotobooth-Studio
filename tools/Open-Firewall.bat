@echo off
chcp 65001 >nul
REM Mở cổng 8080/8443 cho Fotobooth Bridge (chỉ mạng Private/Domain). Cần quyền Administrator.
net session >nul 2>nul
if errorlevel 1 (
  echo Cần chạy với quyền Administrator.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="Fotobooth Bridge" >nul 2>nul
netsh advfirewall firewall add rule name="Fotobooth Bridge" dir=in action=allow protocol=TCP localport=8080,8443 profile=private,domain
if errorlevel 1 ( echo Không tạo được luật tường lửa. & pause & exit /b 1 )
echo Đã mở cổng 8080 và 8443 cho mạng Private/Domain.
echo Nếu iPad/iPhone vẫn không vào được: Windows Settings ^> Network ^> Wi-Fi/Ethernet ^> chọn "Private network".
timeout /t 5 >nul
