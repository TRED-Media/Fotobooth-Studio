# Fotobooth Studio

Phần mềm Photobooth của Fotobooth.vn. Yêu cầu chính thức: `FOTOBOOTH_STUDIO_MASTER_PROMPT.md` (trong thư mục dự án).
Kiến trúc: **React PWA (tiếng Việt, touch-first)** ⇄ **Local Hardware Bridge (Python FastAPI + SQLite)** ⇄ Canon EDSDK / Sony CrSDK / máy in Windows.

> Trạng thái thật của từng tính năng: xem [PROGRESS.md](PROGRESS.md). Chưa có thiết bị thật nào được xác minh (`Hardware Verified` = 0).

## Production
- **Web → Vercel** (`web/`, Vite, output `dist`): bản trình diễn trong trình duyệt, không cần Bridge. **Bridge → máy Windows tại sự kiện** (không lên Vercel).
- **Windows:** nhấp đúp [`Start-Bridge.bat`](Start-Bridge.bat) (hoặc bộ cài `FotoboothStudio-Setup.exe`) → mở `http://<IP>:8080` trên iPad/iPhone/laptop trong LAN; chạy được khi mất Internet.
- Cấu hình: [`.env.example`](.env.example) · Kết nối, HTTPS/WSS, CORS, offline: [DEPLOYMENT.md](DEPLOYMENT.md).

## Chạy thử ngay (chế độ mô phỏng — không cần máy ảnh/máy in)
```bash
cd web && npm install && npm run build          # build giao diện → web/dist
cd ../bridge && pip install -r requirements.txt
python -m fotobooth                              # http://127.0.0.1:8080
```
Lần đầu chạy, bridge tạo `bridge/data/FIRST_RUN_PINS.txt` chứa PIN Vận hành và PIN Chuyên gia ngẫu nhiên (đổi/xoá sau khi nhận).
Mở trình duyệt → **Vận hành** → nhập PIN → *Sự kiện → Tạo sự kiện* (5 bước) → *Kích hoạt & Bắt đầu sự kiện*.
Mọi thứ hiển thị nhãn **“Chế độ mô phỏng”** khi dùng camera/máy in giả.

## Phát triển
```bash
cd web && npm run dev      # Vite :5173, proxy /api → :8080
cd bridge && python -m pytest tests -q        # 51 test bridge
cd web && npm run typecheck && npm test
OP_PIN=<pin> NODE_PATH=$(npm root -g) node web/e2e/flow.cjs        # e2e Playwright (cần bridge đang chạy)
OP_PIN=<pin> NODE_PATH=$(npm root -g) node web/e2e/viewports.cjs   # kiểm tra viewport + vùng chạm
```
## Cấu hình (biến môi trường `FB_*` hoặc `data/settings.json`)
`FB_CAMERA_DRIVER` = `simulator` | `canon` | `sony` · `FB_CANON_SDK_DIR` · `FB_SONY_HELPER_PATH` · `FB_PRINTER_DRIVER` = `simulator` | `windows` · `FB_PORT` · `FB_DATA_DIR`.
Triển khai máy thật: [DEPLOYMENT.md](DEPLOYMENT.md). Canon SDK/Sony SDK **không** nằm trong repo (giấy phép) — xem [SDK_COMPATIBILITY.md](SDK_COMPATIBILITY.md).
