# Giới hạn & vấn đề đã biết
- Chưa có phần cứng thật nào được kiểm thử (Canon, Sony, Epson, DNP, iPad/iPhone).
- Skill UI/UX Pro Max không có trong phiên cloud → design system tự xây; cần rà lại khi có skill.
- Chế độ kiosk trên thiết bị vận hành giữ token vận hành trong `sessionStorage` (UI khoá bằng PIN thoát); chưa tách token khách riêng cho thiết bị đã ghép. Backend vẫn kiểm quyền từng API.
- Gallery QR dùng URL LAN của host (`public_base_url`/IP tự dò): điện thoại khách phải cùng mạng. Chưa có đồng bộ cloud/upload queue.
- Chưa có HTTPS/service worker → PWA iOS “thêm vào màn hình chính” hoạt động nhưng chưa offline-cache; cần chứng chỉ cho Safari khi truy cập LAN qua HTTPS.
- Phiên bỏ dở giữ máy ảnh tối đa 5 phút (nhân viên có nút “Giải phóng máy ảnh”).
- Trình mô phỏng in luôn “hoàn tất”; driver Windows chỉ xác nhận “đã gửi tới máy in”.
- Chưa có: Beauty/Color/LUT, Frame Designer kéo-thả, Screen/Workflow Builder, video, AI, Master Preset đầy đủ, thống kê CSV.
