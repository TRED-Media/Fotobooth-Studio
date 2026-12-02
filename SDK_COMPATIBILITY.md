# Tương thích SDK & máy ảnh

## Canon EDSDK 13.21.10 (bản người dùng cung cấp)
- DLL: `Windows/EDSDK_64/Dll/{EDSDK.dll,EdsImage.dll}` (x64). **Không** đưa DLL vào repo; đặt vào thư mục ngoài repo và khai báo `FB_CANON_SDK_DIR`. Bản 32-bit bị adapter từ chối.
- Release note 13.21.10 liệt kê *Models with confirmed operation* gồm **EOS R50, EOS R100, EOS R6 Mark II** (mục 13.x trước đó). Đây là tuyên bố của Canon, **chưa phải Hardware Verified của dự án**.
- Giấy phép: README của SDK yêu cầu ghi “based in part on the work of the Independent JPEG Group” khi phân phối; kiểm tra điều khoản phân phối thương mại của Canon trước khi đóng gói.

| Chức năng | R50 | R100 | R6 Mark II | Ghi chú |
|---|---|---|---|---|
| Phát hiện/kết nối | Pending | Pending | Pending | `EdsGetCameraList` + `EdsOpenSession` |
| Live view | Pending | Pending | Pending | `EdsDownloadEvfImage` |
| Chụp + nhận JPEG gốc | Pending | Pending | Pending | `PressShutterButton` + `DirItemRequestTransfer`, SaveTo=Host |
| ISO/Av/Tv | Pending | Pending | Pending | chỉ hiện giá trị máy trả về từ `EdsGetPropertyDesc` |
| Quay video + tải clip | Pending | Pending | Pending | wrapper Glambot có; **chưa** tích hợp vào Fotobooth. R100: MovieParam không hỗ trợ (theo ghi chú Glambot) |
| Reconnect khi rút USB | Pending | Pending | Pending | watchdog 3 giây |

## Sony Camera Remote SDK v2.02.00 (Win64)
- C++ only → `native/sony_helper` (CMake + VS2022 + CrSDK `SimpleCli` làm nền). Luồng chụp bám `afShooting.cpp` (S1 lock → chờ FocusIndication → Release down/up → chờ `OnCompleteDownload`), live view bám `getLiveViewAndOSD.cpp`.
- Model Sony cụ thể chưa được người dùng cung cấp → **chưa có capability matrix theo model**; xem danh sách model trong `CrSDK_API_Reference`. Trạng thái: Pending Build & Hardware Verification.
- SDK có phần mã nguồn mở bên thứ ba (libusb, openssl, libssh2, opencv): kiểm tra giấy phép khi phân phối.
## Máy in
Epson L8050, DNP DS-RX1HS: driver Windows chính thức + `WindowsPrinter` (PowerShell). Mọi tổ hợp giấy/cắt strip: Pending Hardware Verification. Không giả định DNP cắt 2×6.
