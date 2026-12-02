// Kiểm tra bố cục & vùng chạm trên nhiều kích thước màn hình (điện thoại, iPad, kiosk dọc/ngang).
const { chromium, devices } = require("playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8080"; const PIN = process.env.OP_PIN; const OUT = process.env.OUT || "/tmp/claude-0/shots";
const VPS = [
  { name: "iphone", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  { name: "ipad-portrait", viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  { name: "ipad-landscape", viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true },
  { name: "kiosk-21-portrait", viewport: { width: 1080, height: 1920 }, hasTouch: true },
  { name: "kiosk-32-landscape", viewport: { width: 1920, height: 1080 }, hasTouch: true },
];
const ROUTES = ["home", "events", "capture", "frames", "library", "settings"];
let bad = 0;
(async () => {
  const browser = await chromium.launch();
  for (const vp of VPS) {
    const ctx = await browser.newContext(vp); const page = await ctx.newPage();
    await page.goto(BASE);
    await page.getByRole("button", { name: "Vận hành" }).click();
    for (const d of PIN) await page.getByRole("button", { name: d, exact: true }).click();
    await page.getByRole("heading", { name: "Trang chủ" }).waitFor();
    for (const r of ROUTES) {
      await page.evaluate((r) => (location.hash = "/" + r), r); await page.waitForTimeout(700);
      const res = await page.evaluate(() => {
        const small = [...document.querySelectorAll("button, a.btn, input, select, [role=switch]")].filter((e) => {
          const b = e.getBoundingClientRect(); if (!b.width || !b.height || e.closest("[hidden]") || e.type === "hidden") return false;
          return (b.height < 44 || b.width < 44) && getComputedStyle(e).visibility !== "hidden" && !e.hidden && e.type !== "file";
        }).map((e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 30) + ` ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
        return { overflow: document.documentElement.scrollWidth - innerWidth, small };
      });
      const flag = res.overflow > 1 || res.small.length;
      if (flag) bad++;
      console.log(`${flag ? "WARN" : "PASS"} ${vp.name} /${r} overflow=${res.overflow} small=${JSON.stringify(res.small)}`);
      if (r === "home" || r === "settings") await page.screenshot({ path: `${OUT}/vp_${vp.name}_${r}.png` });
    }
    // chế độ khách trên viewport này
    await page.evaluate(async () => { const t = sessionStorage.getItem("fb_token"); await fetch("/api/v1/camera/release", { method: "POST", headers: { Authorization: "Bearer " + t } }); location.hash = "/home"; }); await page.waitForTimeout(300);
    await page.getByRole("button", { name: /Bắt đầu sự kiện/ }).click();
    await page.getByRole("button", { name: /Chạm để bắt đầu/ }).first().waitFor();
    await page.screenshot({ path: `${OUT}/vp_${vp.name}_guest_idle.png` });
    await page.getByRole("button", { name: /Chạm để bắt đầu/ }).first().click();
    await page.locator(".countdown").waitFor(); await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/vp_${vp.name}_guest_countdown.png` });
    const lv = await page.evaluate(() => { const i = document.querySelector(".lv img"); return i ? i.naturalWidth : -1; });
    console.log(`${lv > 0 ? "PASS" : "FAIL"} ${vp.name} live view hiển thị trong kiosk (naturalWidth=${lv})`); if (lv <= 0) bad++;
    await ctx.close();
  }
  await browser.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
