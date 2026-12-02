# API v1 (`/api/v1`)
Lỗi: `{"error":{"code","message"(vi),"hint","retryable","correlation_id"}}`; gửi `X-Correlation-Id` để truy vết. Xác thực: `Authorization: Bearer <token>` (hoặc `?t=` cho thẻ `<img>`). Schema OpenAPI: `/api/v1/openapi.json`.
| Nhóm | Endpoint | Quyền |
|---|---|---|
| Auth | `POST /auth/login {role,pin}` · `POST /auth/pair {code}` · `POST /auth/guest` (chỉ loopback) · `GET /auth/me` · `POST /auth/pairing` · `GET/DELETE /devices[/id]` | public / operator |
| Camera | `GET /camera/status` · `GET /camera/capabilities` (op) · `POST /camera/connect` (op) · `POST /camera/release` (op) · `POST /camera/property` (expert) · `GET /camera/liveview.mjpg` · `/liveview.jpg` | guest+ |
| Sự kiện | `GET/POST /events` · `GET/PATCH /events/{id}` · `POST /events/{id}/{duplicate,activate,archive}` · `GET /events/{id}/export` · `POST /events/import` | guest đọc, op ghi |
| Khung | `GET /frames` · `POST/PUT /frames` | guest đọc, expert ghi |
| Phiên | `POST /sessions` · `GET /sessions[/id]` · `POST /sessions/{id}/{capture,render,print,finish,cancel}` | guest+ (list: op) |
| File | `GET /assets/{id}` (ảnh gốc: op+) | guest+ |
| In | `GET /printers` · `PUT /printers/selected` · `GET /print-jobs` · `POST /print-jobs/{id}/{cancel,retry,resolve}` · `POST /print-queue/pause` | op |
| Mạng | `GET /net` (public: base_url, tls) · `WS /ws?t=<token>` (hello + status 2 s/lần; Origin kiểm tra; `ping`→`pong`) · CORS/PNA preflight cho Origin trong `FB_CORS_ORIGINS` · từ chối IP ngoài LAN (403) khi `FB_LAN_ONLY=1` | public / guest+ |
| Khác | `GET /dashboard` · `GET /diagnostics` · `GET /qr.png?data=` · `GET /health` (public) · `GET /g/{token}` gallery công khai |  |
Mã lỗi chính: `BAD_PIN`, `RATE_LIMITED`, `CAMERA_LEASED`, `CAMERA_AF_FAILED`, `CAMERA_DISCONNECTED`, `CAPTURE_IN_PROGRESS`, `RETAKE_LIMIT`, `QUOTA_SESSION`, `QUOTA_EVENT`, `PRINT_NEEDS_CONFIRM`, `BAD_STATE`.
Idempotency: `capture` theo `shot_index`; `print` theo `request_id` (UUID do client sinh).
