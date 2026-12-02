// E2E trên trình duyệt thật: đăng nhập PIN → tạo sự kiện 5 bước → chế độ khách → chụp → ghép khung → in → QR.
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8080";
const PIN = process.env.OP_PIN; const OUT = process.env.OUT || "/tmp/claude-0/shots";
const fails = []; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails.push(m); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(BASE);
  await page.getByRole("button", { name: "Vận hành" }).click();
  for (const d of PIN) await page.getByRole("button", { name: d, exact: true }).click();
  await page.getByRole("heading", { name: "Trang chủ" }).waitFor();
  ok(true, "đăng nhập PIN vận hành");
  await page.screenshot({ path: `${OUT}/01_home.png` });

  await page.getByRole("button", { name: /^Sự kiện/ }).click();
  await page.getByRole("button", { name: /Tạo sự kiện/ }).click();
  await page.getByPlaceholder("Đám cưới Hạnh & Tuấn").fill("Đám cưới Hạnh & Tuấn");
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  // bước 2: đếm ngược 3 → 1
  await page.getByRole("button", { name: "Giảm" }).nth(1).click(); await page.getByRole("button", { name: "Giảm" }).nth(1).click();
  await page.screenshot({ path: `${OUT}/02_wizard_capture.png` });
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await page.screenshot({ path: `${OUT}/03_wizard_frame.png` });
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await page.getByRole("switch", { name: /Tự động in/ }).click();
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await page.screenshot({ path: `${OUT}/04_wizard_preflight.png` });
  await page.getByRole("button", { name: /Kích hoạt & Bắt đầu sự kiện/ }).click();

  // ---- chế độ khách ----
  await page.getByRole("button", { name: /Chạm để bắt đầu/ }).first().waitFor();
  ok(true, "vào chế độ khách (kiosk)");
  ok(await page.getByText("CHẾ ĐỘ MÔ PHỎNG").count() > 0, "nhãn 'Chế độ mô phỏng' hiển thị ở màn khách");
  await page.screenshot({ path: `${OUT}/05_guest_idle.png` });
  const btn = page.getByRole("button", { name: /Chạm để bắt đầu/ }).first();
  await btn.dblclick();   // double-tap không được tạo 2 phiên
  await page.locator(".countdown").waitFor({ timeout: 8000 });
  await page.screenshot({ path: `${OUT}/06_guest_countdown.png` });
  await page.getByText("Bạn thấy ảnh thế nào?").waitFor({ timeout: 30000 });
  await page.screenshot({ path: `${OUT}/07_guest_review.png` });
  await page.getByRole("button", { name: /Ảnh đẹp rồi/ }).click();
  await page.getByText("Ảnh của bạn đã sẵn sàng!").waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/08_guest_result.png` });
  const qrOk = await page.evaluate(() => { const i = document.querySelector('img[alt="Mã QR nhận ảnh"]'); return i && i.naturalWidth > 0; });
  ok(!!qrOk, "mã QR hiển thị");
  await page.getByText(/Đã gửi lệnh in|Đang gửi lệnh in/).waitFor({ timeout: 8000 });
  ok(true, "tự động in đã gửi lệnh");
  await page.getByRole("button", { name: /^Hoàn tất$/ }).click();
  await page.getByText("Cảm ơn bạn!").waitFor();
  await page.screenshot({ path: `${OUT}/09_guest_thanks.png` });
  await page.getByText("Cảm ơn bạn!").click();
  await page.getByRole("button", { name: /Chạm để bắt đầu/ }).first().waitFor();
  ok(true, "tự reset về màn hình chờ");

  // ---- thoát kiosk bằng 5 chạm + PIN ----
  for (let i = 0; i < 5; i++) await page.locator(".exit-corner").click({ force: true });
  await page.getByRole("dialog").waitFor();
  for (const d of PIN) await page.getByRole("dialog").getByRole("button", { name: d, exact: true }).click();
  await page.getByRole("heading", { name: "Trang chủ" }).waitFor();
  ok(true, "thoát kiosk bằng PIN");
  await page.waitForTimeout(800);
  const stats = await page.locator(".stat-card .num, .dev-card b").allTextContents();
  console.log("stats:", stats.join(" | "));
  await page.screenshot({ path: `${OUT}/10_home_after.png` });
  await page.getByRole("button", { name: /^Thư viện ảnh/ }).click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/11_library.png` });
  await page.getByRole("button", { name: /^Cài đặt & Thiết bị/ }).click(); await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/12_settings.png`, fullPage: false });
  await page.getByRole("button", { name: /^Chụp & Quay/ }).click(); await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/13_capture.png` });
  // chụp thật từ màn Chụp & Quay (phiên chạy thử): đếm ngược → chụp → ghép khung → ảnh vừa chụp
  const before = await page.locator(".strip img").count();
  await page.getByRole("button", { name: /^Chụp ảnh$/ }).last().click();
  await page.getByText(/Đã chụp xong/).waitFor({ timeout: 30000 });
  ok(await page.locator(".strip img").count() > before, "Chụp ảnh từ màn Chụp & Quay → ảnh xuất hiện trong dải ảnh vừa chụp");
  await page.screenshot({ path: `${OUT}/13b_capture_after.png` });

  ok(errors.filter((e) => !/liveview|ERR_ABORTED/.test(e)).length === 0, "không có lỗi console/JS: " + JSON.stringify(errors.slice(0, 3)));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} FAIL` : "\nE2E OK");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
