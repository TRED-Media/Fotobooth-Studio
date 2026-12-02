# Triển khai Fotobooth Studio

## 1. Hai phần, hai nơi chạy
| Phần | Chạy ở đâu | Lý do |
|---|---|---|
| **Web (React/Vite)** `web/` | Vercel (`https://fotobooth-lac.vercel.app`) **và/hoặc** do chính Bridge phục vụ | Là file tĩnh |
| **Bridge (Python)** `bridge/` | **Máy Windows ở sự kiện** — KHÔNG deploy lên Vercel | Cần USB máy ảnh (Canon/Sony SDK), driver máy in, ổ đĩa lưu ảnh gốc; Vercel là serverless, không có các thứ đó |

Bản web trên Vercel **không có Bridge nên tự chạy chế độ trình diễn** (máy ảnh/máy in mô phỏng trong trình duyệt, PIN `123456`, dữ liệu chỉ nằm trong tab). Muốn dùng thật, nhập địa chỉ Bridge trong *Đăng nhập → Kết nối Bridge* (hoặc *Cài đặt → Địa chỉ Bridge*).

## 2. Chọn cách kết nối (quan trọng)
Trình duyệt chặn trang **HTTPS** gọi tới **HTTP** ở máy khác (mixed content). Vì vậy:

| Cách | Dùng khi | Cần Internet? | iPad/iPhone |
|---|---|---|---|
| **A. Bridge phục vụ luôn giao diện** — mở `http://<IP máy Windows>:8080` *(khuyến nghị)* | Sự kiện thật, đặc biệt khi có thể mất Internet | **Không** | Chạy ngay, không cần chứng chỉ |
| **B. Giao diện trên Vercel → Bridge HTTPS** — nhập `https://<IP>:8443` | Muốn dùng bản cập nhật mới nhất từ Vercel | Cần để tải trang lần đầu (sau đó trình duyệt có cache, không đảm bảo offline) | Phải cài + tin cậy `ca.crt` |

Cách A là đường chính. Cách B chỉ dùng khi cần; chạy `tools\Enable-HTTPS.bat` (xem mục 5).

## 3. Cài bộ Windows
**Bộ cài (khi đã build):** chạy `FotoboothStudio-Setup.exe` → tuỳ chọn biểu tượng Desktop / tự chạy; cài luật tường lửa cổng 8080/8443 (mạng Private/Domain). Dựng bộ cài bằng `packaging\build_windows.bat` hoặc GitHub Actions *Windows installer* (workflow chạy test + PyInstaller + smoke-test exe + Inno Setup, trả file `FotoboothStudio-Setup.exe` ở mục Artifacts).

**Từ mã nguồn (không cần bộ cài):** cài Python 3.11+ (tick *Add to PATH*), copy cả thư mục dự án, nhấp đúp **`Start-Bridge.bat`**:
1. tạo `.venv`, cài thư viện (lần đầu cần Internet); tạo `bridge\.env` từ `.env.example`;
2. build giao diện nếu chưa có `web\dist` (cần Node 20+) — nên build sẵn rồi copy `web\dist` để máy sự kiện không cần Node;
3. mở tường lửa (Windows hỏi quyền Administrator một lần);
4. mở trình duyệt và in ra địa chỉ LAN cho iPad/iPhone; đóng cửa sổ = dừng Bridge.

PIN Vận hành/Chuyên gia lần đầu: `data\FIRST_RUN_PINS.txt` (bản cài: `%LOCALAPPDATA%\FotoboothStudio\data`). Đổi trong *Cài đặt* rồi xoá file.

## 4. Cấu hình (`.env`)
Toàn bộ biến ở [`.env.example`](.env.example). Bản cài đặt đọc `.env` cạnh `FotoboothBridge.exe` (sửa bằng quyền Administrator); bản mã nguồn đọc `bridge\.env`. Biến môi trường hệ thống thắng file. Không có bí mật nào trong repo.

Phần cứng thật:
- **Canon:** copy `EDSDK.dll` + `EdsImage.dll` (x64) ra thư mục ngoài repo, `FB_CAMERA_DRIVER=canon`, `FB_CANON_SDK_DIR=...`.
- **Sony:** build `native\sony_helper` (VS2022 + CMake, xem `SDK_COMPATIBILITY.md`), `FB_CAMERA_DRIVER=sony`, `FB_SONY_HELPER_PATH=...`; máy ảnh ở chế độ USB *PC Remote*.
- **In:** `FB_PRINTER_DRIVER=windows`, chọn máy in trong *Cài đặt*. SDK không được đóng gói vào bộ cài (giấy phép).

## 5. Bảo mật mạng
- **Chỉ LAN:** mặc định `FB_LAN_ONLY=1` — từ chối mọi IP không thuộc 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, fc00::/7. Không port-forward cổng 8080/8443 ra Internet.
- **Xác thực:** mọi API cần token (PIN → token thiết bị; thiết bị lạ ghép bằng mã 6 số 5 phút, dùng một lần; thu hồi được). WebSocket `/api/v1/ws?t=<token>` dùng cùng token.
- **CORS:** chỉ các Origin trong `FB_CORS_ORIGINS` (mặc định `https://fotobooth-lac.vercel.app` + localhost dev; hỗ trợ `https://*.vercel.app`). Không bao giờ `*`. Cùng nguồn luôn được phép. WebSocket kiểm tra Origin riêng (chống CSWSH).
- **Local/Private Network Access (Chrome/Edge):** bridge trả `Access-Control-Allow-Private-Network: true` cho preflight. Lần đầu trình duyệt có thể hỏi cho phép “thiết bị trong mạng nội bộ” — chọn Cho phép.
- **HTTPS/WSS:** chạy (quyền Admin) `tools\Enable-HTTPS.bat` → tạo CA nội bộ + chứng chỉ có SAN đúng IP/tên máy (EC P-256, ≤397 ngày vì iOS), cài CA vào Windows, lần chạy sau Bridge tự dùng HTTPS cổng 8443 (và WSS). Trên iPad/iPhone: gửi `data\tls\ca.crt` qua AirDrop/email → cài hồ sơ → *Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng chỉ* → bật. Khi IP máy đổi, chạy lại script (CA được giữ, thiết bị không phải cài lại).

## 6. Sự kiện mất Internet
Cách A hoạt động hoàn toàn trong LAN: Bridge phục vụ giao diện (font Be Vietnam Pro đóng gói sẵn, không CDN — đã kiểm tra `dist` không có URL ngoài), lưu ảnh/DB cục bộ, in qua driver cục bộ. Chuẩn bị: một router/switch (không cần Internet), máy Windows cố định IP hoặc dùng router giữ DHCP, iPad vào `http://<IP>:8080`. QR gallery cho khách trỏ về IP LAN nên điện thoại khách phải vào cùng Wi-Fi; chưa có đồng bộ cloud (xem KNOWN_ISSUES).

## 7. Deploy web lên Vercel
Project `fotobooth`: Framework **Vite**, Root Directory **`web`**, Build `npm run build` (gồm `tsc --noEmit`), Output **`dist`**, Install `npm ci`. `web/vercel.json` cấu hình SPA rewrite (không 404 khi F5/đường dẫn sâu), header bảo mật, cache `immutable` cho `/assets` và `/fonts`. Web không cần biến môi trường (`web/.env.example`).

## 8. Vận hành
Kiosk: Windows dùng Edge `--kiosk http://127.0.0.1:8080`; iPad dùng Guided Access. Sao lưu: copy thư mục dữ liệu (DB + media). Chạy thử trước sự kiện: `HARDWARE_TEST.md`.
