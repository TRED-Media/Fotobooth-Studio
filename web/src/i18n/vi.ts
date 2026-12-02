// Toàn bộ chuỗi giao diện (tiếng Việt mặc định). Thêm ngôn ngữ khác bằng cách tạo file cùng cấu trúc (en.ts…).
export const vi = {
  app: { name: "Fotobooth Studio", tagline: "Phần mềm Photobooth của Fotobooth.vn" },
  common: {
    save: "Lưu", cancel: "Huỷ", back: "Quay lại", next: "Tiếp tục", close: "Đóng", retry: "Thử lại", delete: "Xoá",
    loading: "Đang tải…", confirm: "Xác nhận", edit: "Sửa", create: "Tạo mới", duplicate: "Nhân bản", yes: "Có", no: "Không",
    sim: "Chế độ mô phỏng", unavailable: "Chưa khả dụng", soon: "Sắp có", test: "Chạy thử", seconds: "giây", copies: "bản",
    connected: "Đã kết nối", disconnected: "Mất kết nối", ready: "Sẵn sàng", offline: "Ngoại tuyến", none: "Chưa có",
  },
  nav: {
    home: "Trang chủ", events: "Sự kiện", capture: "Chụp & Quay", beauty: "Làm đẹp & Màu ảnh", frames: "Khung ảnh & Giao diện",
    ai: "AI sáng tạo", library: "Thư viện ảnh", settings: "Cài đặt & Thiết bị",
  },
  start: "Bắt đầu sự kiện",
  login: {
    title: "Đăng nhập", guestMode: "Màn hình khách", operatorMode: "Vận hành", expertMode: "Chuyên gia",
    enterPin: "Nhập mã PIN", pinWrong: "Mã PIN không đúng", pairTitle: "Ghép nối thiết bị",
    pairHint: "Nhập mã 6 số hiển thị trên máy vận hành (Cài đặt & Thiết bị → Ghép nối).", pairGo: "Ghép nối",
    hostGuest: "Mở màn hình khách trên máy này", chooseRole: "Chọn chế độ", logout: "Đăng xuất",
    kioskExit: "Thoát chế độ khách", exitPin: "Nhập PIN vận hành để thoát",
  },
  home: {
    title: "Trang chủ", noEvent: "Chưa kích hoạt sự kiện nào", noEventHint: "Tạo hoặc chọn một sự kiện rồi bấm “Bắt đầu sự kiện”.",
    camera: "Máy ảnh", printer: "Máy in", bridge: "Cầu nối", disk: "Ổ đĩa trống", sessions: "Lượt chụp", photos: "Ảnh đã chụp",
    prints: "Ảnh đã in", quota: "Hạn mức in", quickTest: "Chụp thử", testHint: "Chạy một phiên thử, không tính vào hạn mức in.",
    currentEvent: "Sự kiện hiện tại", status: "Trạng thái thiết bị", startGuest: "Bắt đầu sự kiện",
    checkAll: "Kiểm tra toàn hệ thống", printQueue: "Hàng đợi in", gb: "GB", unknownJobs: "lệnh in cần kiểm tra",
  },
  events: {
    title: "Sự kiện", new: "Tạo sự kiện", name: "Tên sự kiện", client: "Khách hàng", venue: "Địa điểm", date: "Ngày tổ chức",
    active: "Đang chạy", draft: "Nháp", archived: "Đã lưu trữ", activate: "Kích hoạt", archive: "Lưu trữ", export: "Xuất cấu hình",
    import: "Nhập cấu hình", shots: "Số ảnh mỗi lượt", countdown: "Đếm ngược (giây)", retakes: "Số lần chụp lại", frame: "Khung ảnh",
    printEnabled: "Cho phép in ảnh", autoPrint: "Tự động in sau khi ghép khung", quotaSession: "Hạn mức in mỗi lượt",
    quotaEvent: "Hạn mức in cả sự kiện", paper: "Khổ giấy in", welcome: "Lời chào ở màn hình khách", idle: "Tự quay về màn hình chờ sau (giây)",
    mirror: "Lật gương hình xem trực tiếp", advanced: "Cài đặt nâng cao", empty: "Chưa có sự kiện. Hãy tạo sự kiện đầu tiên.",
    saved: "Đã lưu sự kiện", activated: "Đã kích hoạt sự kiện", wizard: "Thiết lập nhanh", basic: "Thông tin cơ bản", capture: "Chụp ảnh",
    print: "In ảnh", frameStep: "Khung ảnh", preflight: "Chụp thử & kiểm tra",
  },
  capture: {
    title: "Chụp & Quay", live: "Xem trực tiếp", props: "Thông số máy ảnh", propsHint: "Chỉ hiển thị thông số máy ảnh hiện tại hỗ trợ.",
    testShot: "Chụp thử", noLive: "Chưa có hình xem trực tiếp", video: "Quay video", videoNA: "Quay video: chưa khả dụng trong phiên bản này",
    iso: "ISO", aperture: "Khẩu độ", shutter: "Tốc độ màn trập", expertOnly: "Chỉ chế độ Chuyên gia mới chỉnh được thông số máy ảnh.",
    driver: "Trình điều khiển", model: "Dòng máy", battery: "Pin", shots: "Số ảnh còn lại",
  },
  guest: {
    welcome: "Chạm để bắt đầu", getReady: "Chuẩn bị tạo dáng nhé!", shotOf: (i: number, n: number) => `Ảnh ${i} trên ${n}`,
    smile: "Cười lên nào!", processing: "Đang ghép khung ảnh…", processingHint: "Chờ chút xíu, ảnh đẹp đang được hoàn thiện.",
    review: "Bạn thấy ảnh thế nào?", retake: "Chụp lại ảnh này", retakesLeft: (n: number) => `Còn ${n} lần chụp lại`, looksGood: "Ảnh đẹp rồi!",
    result: "Ảnh của bạn đã sẵn sàng!", print: "In ảnh", printing: "Đang gửi lệnh in…", printed: "Đã gửi lệnh in. Vui lòng chờ nhận ảnh nhé!",
    printFailed: "Chưa in được. Ảnh vẫn gửi cho bạn qua mã QR.", scanQr: "Quét mã QR để nhận ảnh trên điện thoại",
    done: "Hoàn tất", thanks: "Cảm ơn bạn!", thanksHint: "Hẹn gặp lại bạn ở những khoảnh khắc đẹp tiếp theo.",
    quotaOut: "Bạn đã dùng hết lượt in. Hãy quét mã QR để lưu ảnh nhé.", staffMore: "Nhân viên: in thêm",
    cameraProblem: "Máy ảnh đang gặp sự cố", cameraProblemHint: "Vui lòng gọi nhân viên hỗ trợ.", tryAgain: "Thử lại",
    cancelSession: "Huỷ lượt chụp", noEvent: "Sự kiện chưa sẵn sàng", noEventHint: "Nhân viên cần kích hoạt một sự kiện.",
    stillThere: "Bạn vẫn ở đó chứ?", stillHint: "Lượt chụp sẽ tự kết thúc nếu không chạm vào màn hình.",
    busy: "Máy ảnh đang phục vụ một lượt khác.",
  },
  library: {
    title: "Thư viện ảnh", empty: "Chưa có phiên chụp nào.", sessionAt: "Phiên", open: "Mở", reprint: "In lại", download: "Tải ảnh ghép",
    qr: "Mã QR gửi khách", status: "Trạng thái", photos: "ảnh", exportAll: "Xuất toàn bộ", filter: "Lọc theo sự kiện", allEvents: "Tất cả sự kiện",
    test: "Chạy thử", originals: "Ảnh gốc", final: "Ảnh đã ghép khung", printsHeading: "Lệnh in", staffPin: "PIN vận hành để in thêm",
  },
  status: {
    capturing: "Đang chụp", reviewing: "Xem lại", ready: "Đã ghép khung", completed: "Hoàn tất", cancelled: "Đã huỷ", error: "Lỗi",
    done: "Đã chụp", pending: "Đang chụp", failed: "Lỗi",
  },
  print: {
    waiting: "Chờ", rendering: "Đang xử lý", queued: "Trong hàng đợi", spooling: "Đang gửi tới máy in", sent: "Đã gửi tới máy in",
    done: "Hoàn tất", error: "Lỗi", cancelled: "Đã huỷ", unknown: "Chưa rõ kết quả — cần kiểm tra",
    sentHint: "“Đã gửi tới máy in” nghĩa là Windows đã nhận lệnh; bản in vật lý chưa được xác minh.",
    pause: "Tạm dừng hàng đợi", resume: "Tiếp tục hàng đợi", cancel: "Huỷ lệnh", retry: "In lại", paused: "Hàng đợi đang tạm dừng",
    unknownAsk: "Bản in này đã ra khỏi máy chưa?", printedYes: "Đã in rồi", printedNo: "Chưa in", confirmRetry: "Tôi đã kiểm tra, in lại",
  },
  settings: {
    title: "Cài đặt & Thiết bị", printers: "Máy in", selected: "Đang dùng", pick: "Chọn", pairing: "Ghép nối iPad / iPhone", pairHint:
      "Tạo mã 6 số (hiệu lực 5 phút), nhập trên thiết bị cần ghép. Mỗi thiết bị nhận quyền riêng, có thể thu hồi.",
    makeCode: "Tạo mã ghép nối", pairRole: "Vai trò", devices: "Thiết bị đã ghép nối", revoke: "Thu hồi", lastSeen: "Hoạt động gần nhất",
    diag: "Chẩn đoán", runDiag: "Kiểm tra lại", open: "Mở trên iPad/iPhone", lan: "Địa chỉ trong mạng nội bộ", sim: "Đang dùng chế độ mô phỏng",
    simHint: "Chế độ mô phỏng không phải thiết bị thật. Cấu hình máy ảnh/máy in thật trong DEPLOYMENT.md.", revoked: "Đã thu hồi",
    role: { guest: "Màn hình khách", operator: "Vận hành", expert: "Chuyên gia" },
  },
  soon: {
    beautyTitle: "Làm đẹp & Màu ảnh", beautyBody: "Mịn da, cân màu da, bộ lọc màu và LUT thuộc Giai đoạn 2. Ảnh gốc luôn được giữ nguyên.",
    aiTitle: "AI sáng tạo", aiBody: "Ảnh AI, tách nền và preset phong cách thuộc Giai đoạn 5, cần cấu hình nhà cung cấp và xin đồng ý của khách.",
    designer: "Trình thiết kế khung kéo-thả thuộc Milestone tiếp theo. Hiện bạn có thể chọn khung dựng sẵn hoặc nhập khung PNG qua cấu hình.",
  },
  errors: {
    network: "Không kết nối được tới máy chủ Fotobooth", unknown: "Đã có lỗi xảy ra", unauthorized: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
  },
};
export type Strings = typeof vi;
export const t = vi;
