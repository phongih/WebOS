/*
 * End to end through the real stack: browser → web → API → PostgreSQL, extracting a real WordPress.
 * Needs dev/wordpress (port 8091) and `WEBOS_ALLOW_PRIVATE_TARGETS=1 dev/up.sh`. Screenshots go to $SHOTS.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

const require = createRequire(import.meta.url);
const load = (m) => {
  try {
    return require(m);
  } catch {
    return require(`${execSync("npm root -g").toString().trim()}/${m}`);
  }
};
const { chromium } = load("playwright");
const axe = readFileSync(
  createRequire(new URL("../apps/web/package.json", import.meta.url)).resolve(
    "axe-core/axe.min.js",
  ),
  "utf8",
);
const BASE = process.env.BASE ?? "http://127.0.0.1:5180",
  SITE = process.env.SITE ?? "http://127.0.0.1:8091/",
  SHOTS = process.env.SHOTS;
const browser = await chromium.launch(
  process.env.CHROME ? { executablePath: process.env.CHROME } : {},
);
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  locale: "vi-VN",
  colorScheme: process.env.DARK ? "dark" : "light",
});
const page = await context.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`pageerror ${e.message}`));
page.on("console", (m) => m.type() === "error" && problems.push(`console ${m.text()}`));
let n = 0;
async function check(name) {
  await page.evaluate(axe);
  const v = await page.evaluate(() =>
    window.axe
      .run(document, { runOnly: ["wcag2a", "wcag2aa"] })
      .then((r) => r.violations.map((x) => `${x.id}: ${x.nodes[0].html.slice(0, 160)}`)),
  );
  if (v.length) problems.push(`axe ${name}: ${v.join(" | ")}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 1) problems.push(`${name} overflows by ${wide}px`);
  if (SHOTS)
    await page.screenshot({
      path: `${SHOTS}/${String(++n).padStart(2, "0")}-${name}.png`,
      fullPage: true,
    });
}
const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
const signIn = async (who) => {
  await page.goto(BASE);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(BASE);
  await button(who).click();
  await page.getByRole("heading", { name: "Website", exact: true }).waitFor();
};
const tab = (name) => page.getByRole("tab", { name }).click();

await page.goto(BASE);
await button("Bình (vận hành)").waitFor();
await check("dang-nhap");
await signIn("Bình (vận hành)");
await button("+ Thêm website").click();
await page.getByLabel("Tên").fill("Trung tâm Mẫu");
await page.getByLabel("Địa chỉ").fill(SITE);
await page.getByLabel("Ghi rõ căn cứ").fill("Website thử nghiệm nội bộ, dữ liệu giả");
await check("them-website");
await page.locator("form").getByRole("button", { name: "Thêm website" }).click();
await page.getByRole("heading", { name: "Khảo sát website" }).waitFor();
for (const [adapter, count] of [
  ["generic-crawler", 1],
  ["wordpress", 2],
]) {
  await page.getByLabel("Cách đọc").selectOption(adapter);
  await button("Bắt đầu khảo sát").click();
  await page.waitForFunction(
    (c) => document.querySelectorAll("main li a[href^='/snapshots/']").length === c,
    count,
    { timeout: 90_000 },
  );
  await page.getByRole("heading", { name: "Khảo sát website" }).waitFor();
}
const project = page.url();
await check("du-an");
for (const box of await page.getByRole("checkbox").all()) await box.check();
await button("So sánh hai bản đã chọn").click();
await page.getByRole("heading", { name: "Hai cách đọc cùng một website" }).waitFor();
await check("so-sanh");

await signIn("Chi (kiến trúc sư)");
await page.goto(project);
await page.locator("main li").filter({ hasText: "Thu thập công khai" }).getByRole("link").click();
await page.getByRole("heading", { name: "Cần chú ý" }).waitFor();
await check("tong-quan");
for (const [t, name] of [
  ["Cấu trúc", "cau-truc"],
  ["Nội dung", "noi-dung"],
  ["Giao diện", "giao-dien"],
  ["Chức năng", "chuc-nang"],
  ["Kiến trúc đích", "kien-truc-dich"],
  ["Kiểm định", "kiem-dinh"],
]) {
  await tab(t);
  await page.waitForTimeout(250);
  await check(name);
}
await tab("Chức năng");
await button("Đăng ký tư vấn").click();
await page.getByRole("dialog").waitFor();
await check("vi-sao");
await button("Đóng").click();
await tab(/^Cần quyết định/);
await check("can-quyet-dinh");
const section = (h) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: h }) });
for (;;) {
  const open = section(/^Mất mát/).getByRole("button", { name: "Chấp nhận", exact: true });
  const left = await open.count();
  if (!left) break;
  await open.first().click();
  await page.getByLabel("Lý do").fill("Làm lại phần xử lý ở website mới");
  await button("Lưu quyết định").click();
  await page.waitForFunction(
    (k) =>
      [...document.querySelectorAll("button")].filter((b) => b.textContent === "Chấp nhận").length <
      k,
    left,
  );
}
for (;;) {
  const open = section(/^Diễn giải/).getByRole("button", { name: "Đúng", exact: true });
  const left = await open.count();
  if (!left) break;
  await open.first().click();
  await page.waitForFunction(
    (k) =>
      [...document.querySelectorAll("button")].filter((b) => b.textContent === "Đúng").length < k,
    left,
  );
}
await tab("Tổng quan");
await page.getByLabel("Ghi chú nghiệm thu").fill("Đủ thông tin để lập kế hoạch");
await button("Nghiệm thu bản chụp").click();
await page.getByRole("heading", { name: "Đã nghiệm thu" }).waitFor();
await check("da-nghiem-thu");
await page.getByRole("link", { name: "Nhật ký" }).click();
await page.getByText("Nghiệm thu bản chụp").first().waitFor();
await check("nhat-ky");
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(BASE);
await page.getByRole("heading", { name: "Trung tâm Mẫu" }).first().waitFor();
await check("dien-thoai-website");
await page.goto(project);
await page.locator("main li").filter({ hasText: "Thu thập công khai" }).getByRole("link").click();
await page.getByRole("heading", { name: "Đã thấy gì, chưa thấy gì" }).waitFor();
await check("dien-thoai-tong-quan");
await signIn("Em (quản trị)");
assert.equal(
  await page.getByText("Trung tâm Mẫu").count(),
  0,
  "another organization must see nothing",
);
await browser.close();
assert.deepEqual(problems, []);
console.log("journey: OK");
