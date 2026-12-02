# Kiểm thử phần cứng (điền kết quả thật, không tự điền số liệu)

## Camera (mỗi model một cột trong SDK_COMPATIBILITY.md)
1. Windows 10/11 x64, cắm USB, tắt EOS Utility/Wi-Fi máy. `FB_CAMERA_DRIVER=canon FB_CANON_SDK_DIR=<...EDSDK_64\Dll>`.
2. Trang chủ phải báo tên máy; *Chụp & Quay* thấy live view; chạy phiên thử → ảnh gốc `.jpg` đúng độ phân giải máy (không phải 960×640 của live view).
3. Rút USB giữa phiên → báo lỗi tiếng Việt, cắm lại → tự kết nối ≤ 10 giây, không chụp trùng.
4. Ghi: model, firmware, SDK, ngày, kết quả, độ trễ live view/chụp (p50/p95).
## Sony: build `native/sony_helper` (xem DEPLOYMENT.md), chạy `fb_sony_helper.exe` bằng tay: `list`, `connect 0`, `lv`, `shoot C:\temp`.
## In: Epson L8050 (4×6, 5×7, A4), DNP RX1HS (4×6): in thử 1 và nhiều bản, hết giấy/offline, tắt máy in giữa chừng, restart bridge khi đang in (job phải thành *Chưa rõ*), kiểm khớp lề/scale bằng thước.
## iOS/LAN: Safari iPhone/iPad, ghép nối, PWA thêm vào màn hình chính, xoay màn hình, thiết bị không token bị chặn.
## Stress/soak: 100 phiên mô phỏng liên tiếp (script chưa viết — Pending), 1 ca thật nhiều giờ.
