# Kiến trúc

```
React PWA (web/)  ──HTTP/MJPEG──►  Bridge FastAPI (bridge/fotobooth)
                                     ├─ camera/  CameraAdapter: simulator | canon (ctypes EDSDK) | sony (helper C++ qua stdin/stdout JSON)
                                     ├─ sessions.py  máy trạng thái phiên, lưu ảnh gốc atomic, ghép khung
                                     ├─ imaging.py   render khung đúng pixel/DPI (Pillow, font Be Vietnam Pro)
                                     ├─ printing/    driver (simulator | Windows PowerShell/System.Drawing) + hàng đợi bền vững SQLite
                                     ├─ auth.py      PIN (PBKDF2) · token theo thiết bị · mã ghép nối 6 số/5 phút · thu hồi
                                     ├─ events.py    sự kiện + cấu hình có version, import/export
                                     └─ db.py / storage.py  SQLite WAL + migration; media trên đĩa, ghi atomic, chặn path traversal
```
## Quyết định chính
- **Python + FastAPI cho bridge** (không .NET): dự án Glambot sẵn có của Fotobooth.vn đã dùng Python + wrapper ctypes cho Canon EDSDK chạy được; tái sử dụng giảm rủi ro. Sony CrSDK chỉ có C++ → tiến trình phụ `native/sony_helper`.
- **React + TypeScript + Vite + Zustand + Tailwind 4** cho giao diện (PWA, không thư viện UI nặng; design system riêng, xem DESIGN_SYSTEM.md).
- **Server là nguồn sự thật** của phiên chụp: client không thể bỏ qua bước (render trước khi chụp đủ, in vượt hạn mức…).
- **Camera lease**: một phiên giữ máy ảnh tại một thời điểm (TTL 5 phút, gia hạn khi chụp); `CameraManager` serialize mọi lệnh; live view gộp từ nhiều client.
- **Không tự retry lệnh chụp/in khi kết quả chưa xác định** (tránh chụp/in trùng). In: `error` (chắc chắn chưa in) ≠ `unknown` (phải nhân viên xác nhận).
- **Ảnh gốc bất biến**: ghi atomic + SHA-256; ảnh ghép khung là asset mới. Live view không bao giờ được lưu thay ảnh gốc.
- Phiên dùng **snapshot cấu hình** sự kiện lúc tạo.
## Bảo mật
Mọi API (trừ `/health`, `/auth/*`, gallery `/g/<token>`) cần token; vai trò guest < operator < expert kiểm ở backend. Token khách cấp tự động chỉ cho loopback (máy host); thiết bị khác phải ghép nối. Giới hạn thử PIN/mã ghép. Gallery dùng token ngẫu nhiên 144-bit, chỉ lộ ảnh ghép + preview sau khi phiên hoàn tất, không lộ ảnh gốc.
## Chưa làm / ghi chú
Xem KNOWN_ISSUES.md và PROGRESS.md.
