# Triển khai trên Windows host
1. Windows 11 x64 (hoặc 10), Python 3.12 x64, Node 20+ (chỉ để build giao diện). Cài driver Epson/DNP chính thức và in thử trang test.
2. `cd web && npm ci && npm run build`; `cd bridge && py -3.12 -m venv .venv && .venv\Scripts\pip install -r requirements.txt`.
3. **Canon:** chép `EDSDK.dll` + `EdsImage.dll` (x64, `EDSDK_64\Dll`) vào thư mục ngoài repo, vd `C:\FotoboothSDK\canon`; đặt `FB_CAMERA_DRIVER=canon`, `FB_CANON_SDK_DIR=C:\FotoboothSDK\canon`.
4. **Sony:** cài Visual Studio 2022 + CMake; giải nén `CrSDK_v2.02.00_..._Win64.zip` và `SimpleCli.zip`; `cmake -S native\sony_helper -B build -G "Visual Studio 17 2022" -A x64 -DCRSDK_DIR=<...\SimpleCli>` rồi `cmake --build build --config Release`. Đặt `FB_CAMERA_DRIVER=sony`, `FB_SONY_HELPER_PATH=<...\fb_sony_helper.exe>`. Máy Sony: chế độ kết nối USB *PC Remote*.
5. In: `FB_PRINTER_DRIVER=windows`, chọn máy in trong *Cài đặt & Thiết bị*. DNP: chọn đúng media trong Printing Preferences.
6. `run_windows.bat`. PIN lần đầu ở `bridge\data\FIRST_RUN_PINS.txt`.
7. **iPad/iPhone:** cùng mạng LAN, mở `http://<IP máy host>:8080`; ghép nối bằng mã 6 số (Cài đặt & Thiết bị). Cho Safari/PWA đầy đủ cần HTTPS với chứng chỉ tin cậy (chưa tự động hoá — xem KNOWN_ISSUES). Không mở cổng 8080 ra Internet.
8. Kiosk: Windows dùng Edge `--kiosk`; iPad dùng Guided Access. Sao lưu: copy thư mục `bridge\data` (DB + media).
