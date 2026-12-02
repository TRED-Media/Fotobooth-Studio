# Tiến độ (trạng thái thật)

Trạng thái: `Implemented` · `Simulator Verified` · `Hardware Verified` · `Pending` · `Blocked`. Cập nhật lần cuối: 2026-12-02.
**Chưa có thiết bị thật nào được kiểm thử** (không có máy ảnh/máy in trong môi trường cloud).

| Tính năng | Trạng thái | Kiểm thử đã chạy |
|---|---|---|
| Bridge API v1, SQLite + migration, lỗi có cấu trúc, correlation ID | Simulator Verified | 51 pytest |
| Auth: PIN (PBKDF2), ghép nối 6 số, token, thu hồi, rate limit, guest chỉ loopback | Simulator Verified | pytest |
| Sự kiện: tạo/sửa/nhân bản/kích hoạt/lưu trữ/import-export, snapshot cấu hình | Simulator Verified | pytest + e2e |
| Setup Wizard 5 bước | Implemented | e2e Playwright |
| Phiên chụp: máy trạng thái, chống chụp trùng/song song, chụp lại, lưu ảnh gốc atomic+SHA-256, recovery sau crash | Simulator Verified | pytest (gồm 5 request song song → 1 lần chụp) |
| Camera Simulator (nhãn “Chế độ mô phỏng”) | Simulator Verified | pytest, e2e |
| Canon EDSDK adapter (live view, chụp ảnh gốc, nhận file, ISO/Av/Tv) — dựa trên wrapper Glambot + hằng số đối chiếu header 13.21.10 | **Implemented — Pending Hardware Verification** (R50 / R100 / R6 Mark II đều Pending). Chưa chạy được trên Linux, chưa import-test với DLL | — |
| Sony CrSDK helper (C++) + adapter Python | **Implemented — Pending Build & Hardware Verification**. Đã kiểm tra cú pháp với header thật (`g++ -fsyntax-only`), chưa build/link/chạy | — |
| Ghép khung đúng pixel/DPI, font tiếng Việt, 4 khung dựng sẵn | Simulator Verified | pytest (kích thước đúng 1200×1800, 600×1800 @300 DPI) |
| Hàng đợi in bền vững: idempotent, quota, pause, cancel, retry, unknown không tự retry, recovery | Simulator Verified | pytest |
| Driver in Windows (PowerShell System.Drawing) Epson L8050 / DNP RX1HS | **Implemented — Pending Hardware Verification** | — |
| Gallery QR (`/g/<token>`), token ngẫu nhiên, cách ly session, không lộ ảnh gốc | Simulator Verified | pytest |
| Giao diện khách (kiosk), vận hành, sự kiện, thư viện, cài đặt, chụp & quay (xem trực tiếp) | Simulator Verified | e2e + 30 kiểm tra viewport |
| Làm đẹp / màu ảnh / LUT, thiết kế khung kéo-thả, Screen Designer, Workflow Builder | Pending | — |
| Quay video, AI Studio | Pending (Blocked: cần provider/API key + phần cứng) | — |
| Mạng: CORS allowlist, Private Network Access, chỉ-LAN, WebSocket trạng thái, HTTPS/WSS (CA nội bộ + `make_cert`) | Simulator Verified | pytest, gồm server uvicorn TLS thật + WSS; trình duyệt thật cross-origin (Playwright) |
| Giao diện đổi địa chỉ Bridge, cảnh báo mixed content, chỉ báo liên kết thời gian thực | Simulator Verified | vitest + Playwright |
| Web trên Vercel (SPA rewrite, build sạch `npm ci`), chế độ trình diễn trong trình duyệt | Simulator Verified (xem mục Deploy) | build + e2e |
| `Start-Bridge.bat`, `Enable-HTTPS.bat`, `Open-Firewall.bat` | **Implemented — Pending Windows Verification** (viết cho cmd.exe, chưa chạy trên Windows) | — |
| Bộ cài Windows (PyInstaller + Inno Setup) | **Implemented — Pending Windows Build**. PyInstaller đã build và chạy thử trên Linux (UI, API, `--make-cert`); `.iss` chưa biên dịch; có workflow GitHub Actions `windows-installer` | smoke Linux |
| iOS thật / Safari, PWA offline service worker | Pending | — |
| Stress 100 phiên, soak, benchmark | Pending | — |

## Bước tiếp theo
1. Trên máy Windows có máy ảnh: build `native/sony_helper`, chạy Canon/Sony thử theo HARDWARE_TEST.md.
2. Milestone 3: Beauty/Color/LUT (Pillow/NumPy trước, MediaPipe/ONNX sau), Frame Designer kéo-thả.
3. Service worker + HTTPS LAN cho PWA iPad.
