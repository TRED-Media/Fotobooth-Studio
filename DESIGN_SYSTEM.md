# Design system

**Ghi chú về UI/UX Pro Max:** skill này *không có* trong phiên cloud xây dựng bản đầu (danh sách skill khả dụng không chứa nó). Design system dưới đây do mình tự xây theo yêu cầu mục 2 của master prompt. Khi chạy lại phiên trên máy có skill, nên rà soát lại bằng skill rồi cập nhật file này.

- **Hướng thẩm mỹ:** studio tối, một màu nhấn vàng ấm (`--accent #ffd166`), ảnh xem trước lớn, ít viền/bóng, không glassmorphism. Token CSS ở `web/src/styles.css`.
- **Chữ:** Be Vietnam Pro 400/700, lưu local (`/fonts`, offline), đã kiểm tra dấu tiếng Việt (render canvas + giao diện).
- **Cảm ứng:** nút ≥ 52 px (kiosk 84 px), khoảng cách ≥ 8 px, không dùng hover; bàn phím số cảm ứng cho PIN/mã ghép; khoá double-tap ở server (idempotent) và client (cờ `busy`).
- **Bố cục:** máy tính = sidebar 264 px; tablet = rail icon; điện thoại = tab dưới cùng. Guest kiosk dùng đơn vị `vmin` nên đúng ngang/dọc 21–65 inch. Safe-area iOS + `interactive-widget=resizes-content`.
- **Menu chính 8 nhóm** đúng mục 4.1; “Làm đẹp & Màu ảnh”, “AI sáng tạo” gắn nhãn *Sắp có* (không giả chức năng).
- **i18n:** mọi chuỗi ở `web/src/i18n/vi.ts`; component không hardcode chuỗi hiển thị chính.
- **Kiểm thử đã chạy:** `web/e2e/viewports.cjs` — 6 màn × 5 kích thước (iPhone 390×844, iPad dọc/ngang, kiosk 1080×1920 và 1920×1080): không tràn ngang, không vùng chạm < 44 px, live view hiển thị trong kiosk.
- **Chưa kiểm:** Safari/iOS thật, trình đọc màn hình, độ tương phản bằng công cụ (mới kiểm bằng mắt).
