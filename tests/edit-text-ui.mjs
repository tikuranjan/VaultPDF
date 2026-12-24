// Browser deep tests for Edit Text in the archive Studio (headless Chromium)
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { createServer } from "http";
import { readFileSync, existsSync, statSync, mkdirSync, rmSync, readdirSync } from "fs";
import { join, extname, resolve } from "path";
import * as PDFLib from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "..");
// Local testing: serve the Studio with the Pro gate switched off (the documented way to test locked tools)
const FX = resolve(new URL(".", import.meta.url).pathname, "fx");
const DL = resolve(new URL(".", import.meta.url).pathname, "dl-ui");
const PORT = 8771;
const T = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff": "font/woff" };
const srv = createServer((req, res) => {
  const p = join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  let body = readFileSync(p);
  if (p.endsWith("proLicense.js")) body = Buffer.from(body.toString().replace("PRO_GATING_ENABLED = true", "PRO_GATING_ENABLED = false"));
  res.writeHead(200, { "Content-Type": T[extname(p)] || "application/octet-stream" }); res.end(body);
});
await new Promise((r) => srv.listen(PORT, r));
rmSync(DL, { recursive: true, force: true }); mkdirSync(DL, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), headless: true, args: chromium.args });
const cdp = await browser.target().createCDPSession();
await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DL, eventsEnabled: true });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const consoleErrors = [];
const allConsole = [];
page.on("console", (m) => { allConsole.push(`${m.type()}: ${m.text()}`); if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));
const externalRequests = [];
page.on("request", (r) => { const u = new URL(r.url()); if (u.hostname !== "localhost") externalRequests.push(r.url()); });

const listDl = () => { for (const f of readdirSync(DL)) rmSync(join(DL, f), { force: true }); return []; };
async function nextDownload(timeout = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const now = readdirSync(DL).filter((f) => !f.endsWith(".crdownload"));
    if (now.length) { await sleep(200); return join(DL, now[0]); }
    await sleep(150);
  }
  return null;
}
async function upload(id, file) { await (await page.$(`#${id}`)).uploadFile(file); await sleep(400); }
async function overlayRect() {
  await page.$eval("#edittext-overlay", (el) => el.scrollIntoView({ block: "start" }));
  await sleep(150);
  return page.$eval("#edittext-overlay", (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
}
const at = (r, fx, fy) => ({ x: r.x + r.w * fx, y: r.y + r.h * fy });
async function plainText(file, pageNo = 1) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(readFileSync(file)) }).promise;
  return (await (await doc.getPage(pageNo)).getTextContent()).items.map((t) => t.str).join(" ");
}
async function items(file, pageNo = 1) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(readFileSync(file)) }).promise;
  const pg = await doc.getPage(pageNo);
  const vp = pg.getViewport({ scale: 1 });
  return (await pg.getTextContent()).items.filter((i) => i.str.trim()).map((i) => {
    const [vx, vy] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
    return { s: i.str, nx: vx / vp.width, ny: vy / vp.height };
  });
}
const sumText = () => page.$eval("#edittext-summary", (el) => el.textContent);
const exportDisabled = () => page.$eval("#btn-edittext-export", (b) => b.disabled);
const status = () => page.$eval("#status-edittext", (el) => el.textContent.trim());

// ---------- start
await page.goto(`http://localhost:${PORT}/src/studio/studio.html`, { waitUntil: "networkidle0" });
await sleep(600);
await page.click('button.tab[data-tab="edittext"]');
await sleep(300);
check("Edit Text tab opens", await page.$eval("#panel-edittext", (el) => getComputedStyle(el).display !== "none"));
check("export is disabled before any edit", await exportDisabled());
check("Edit Text tab is free (no PRO pill)", !(await page.$eval('button.tab[data-tab="edittext"]', (b) => b.textContent)).includes("PRO"));
check("Edit Text panel is not locked", !(await page.$eval("#panel-edittext", (el) => el.classList.contains("is-pro-locked"))));

// ---------- 1. place text on a normal page and export
const dl1 = listDl();
await upload("input-edittext", resolve(FX, "normal.pdf"));
await page.waitForSelector("#edittext-viewer:not([hidden])", { timeout: 10000 });
await sleep(600);
let r = await overlayRect();
await page.$eval("#edittext-value", (el) => { el.value = ""; });
await page.click("#edittext-value");
await page.keyboard.type("Approved");
await page.$eval("#edittext-size", (el) => { el.value = "16"; el.dispatchEvent(new Event("input", { bubbles: true })); });
let p = at(r, 0.2, 0.3);
await page.mouse.click(p.x, p.y);
await sleep(250);
check("text placed by click is listed in the summary", /1 text item/.test(await sumText()), await sumText());
check("export becomes enabled after one edit", !(await exportDisabled()));
await page.click("#btn-edittext-export");
let f1 = await nextDownload();
if (f1) {
  const its = await items(f1, 1);
  const hit = its.find((i) => i.s.includes("Approved"));
  check("placed text appears in the saved PDF", !!hit, JSON.stringify(its.map((i) => i.s)));
  check("placed text lands at the clicked position (x within 2%)", hit && Math.abs(hit.nx - 0.2) < 0.02, `x=${hit?.nx?.toFixed(3)}`);
  check("placed text lands at the clicked position (y within 2%)", hit && Math.abs(hit.ny - (0.3 + 16 / 300)) < 0.03, `y=${hit?.ny?.toFixed(3)}`);
  check("original text is kept", (await plainText(f1, 1)).includes("PAGE ONE BASE"));
} else check("export produced a file", false, await status());

// ---------- 2. Undo removes the last edit; Ctrl+Z works when focus is on the page
await page.click("#edittext-undo");
await sleep(200);
check("undo removes the text item", /0 text item/.test(await sumText()), await sumText());
await page.click("#edittext-undo");
await sleep(100);
check("undo on an empty history does nothing and does not crash", /0 text item/.test(await sumText()));

// ---------- 3. Multi-page: items stay on their own page; undo across pages
r = await overlayRect();
await page.click("#edittext-value", { clickCount: 3 });
await page.keyboard.type("Page one note");
p = at(r, 0.1, 0.5);
await page.mouse.click(p.x, p.y);
await sleep(200);
await page.click("#edittext-next");
await sleep(600);
r = await overlayRect();
await page.click("#edittext-value", { clickCount: 3 });
await page.keyboard.type("Page two note");
p = at(r, 0.1, 0.5);
await page.mouse.click(p.x, p.y);
await sleep(200);
check("two items, one per page, summary counts both", /2 text item/.test(await sumText()), await sumText());
await page.click("#edittext-prev");
await sleep(500);
const onPage1 = await page.$$eval("#edittext-overlay .text-item", (els) => els.map((e) => e.textContent));
check("page 1 shows only page 1's item", onPage1.length === 1 && onPage1[0].includes("Page one"), JSON.stringify(onPage1));
// clear this page: only page 1's item goes
await page.click("#edittext-clear-page");
await sleep(200);
check("clear page removes only the current page's item", /1 text item/.test(await sumText()), await sumText());
await page.click("#edittext-undo");
await sleep(200);
check("undo restores the cleared page item", /2 text item/.test(await sumText()), await sumText());
await page.click("#edittext-next");
await sleep(400);
check("page 2 item is still there after navigating", (await page.$$eval("#edittext-overlay .text-item", (els) => els.length)) === 1);

// ---------- 4. Blank text defaults to "New text"
await page.click("#edittext-clear-page");
await sleep(150);
await page.$eval("#edittext-value", (el) => { el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); });
r = await overlayRect();
p = at(r, 0.3, 0.7);
await page.mouse.click(p.x, p.y);
await sleep(200);
const defVal = await page.$eval("#edittext-value", (el) => el.value);
check("empty text box places 'New text' instead of nothing", defVal === "New text", `value="${defVal}"`);

// ---------- 5. Delete selected via the Delete key, and Backspace inside the text box is safe
r = await overlayRect();
p = at(r, 0.35, 0.75);
await page.$eval("#edittext-value", (el) => { el.value = "DELME"; });
await page.mouse.click(p.x, p.y);
await sleep(200);
const beforeDel = await sumText();
const nBefore = Number((beforeDel.match(/(\d+) text item/) || [0, 0])[1]);
check("placing an item adds one to the count", nBefore >= 1, beforeDel);
// Backspace while typing in the text box must edit the box, not delete the item
await page.click("#edittext-value");
await page.keyboard.press("Backspace");
await sleep(100);
check("Backspace in the text box leaves the item in place", (await sumText()).includes(`${nBefore} text item`), await sumText());
// Select the item by clicking it (focus leaves the input), then press Delete
const itemBox = await page.$(".text-item");
await itemBox.click();
await sleep(150);
await page.keyboard.press("Delete");
await sleep(150);
check("Delete key removes the selected item when focus is not in a text field", (await sumText()).includes(`${nBefore - 1} text item`), await sumText());

// ---------- 6. Whiteout drag, and cover-only behaviour
await page.click("#mode-edit-whiteout");
await sleep(150);
r = await overlayRect();
const w1 = at(r, 0.05, 0.12), w2 = at(r, 0.6, 0.2);
await page.mouse.move(w1.x, w1.y); await page.mouse.down(); await page.mouse.move(w2.x, w2.y, { steps: 6 }); await page.mouse.up();
await sleep(200);
check("whiteout drag adds one whiteout box", /1 whiteout box/.test(await sumText()), await sumText());
await page.click("#btn-edittext-export");
const f6 = await nextDownload();
if (f6) {
  const t = await plainText(f6, 1);
  check("whiteout keeps the text beneath it selectable (limit of cover-only)", t.includes("PAGE ONE BASE"), JSON.stringify(t.slice(0, 80)));
}

// ---------- 7. Rotated page: placement must match what was clicked
await page.click("#edittext-clear-page");
await page.click("#edittext-undo");
await sleep(100);
listDl();
await upload("input-edittext", resolve(FX, "rotated.pdf"));
await page.waitForSelector("#edittext-viewer:not([hidden])", { timeout: 10000 });
await sleep(600);
await page.click("#mode-edit-text");
await page.$eval("#edittext-value", (el) => { el.value = ""; });
await page.click("#edittext-value");
await page.keyboard.type("ROTPLACE");
r = await overlayRect();
p = at(r, 0.25, 0.35);
await page.mouse.click(p.x, p.y);
await sleep(200);
await page.click("#btn-edittext-export");
const f7 = await nextDownload();
if (f7) {
  const its = await items(f7, 1);
  const hit = its.find((i) => i.s.includes("ROTPLACE"));
  check("rotated page: text placed where clicked (x within 3%)", hit && Math.abs(hit.nx - 0.25) < 0.03, `x=${hit?.nx?.toFixed(3)} want 0.25`);
  check("rotated page: text placed where clicked (y within 4%)", hit && Math.abs(hit.ny - (0.35 + 14 / 200)) < 0.04, `y=${hit?.ny?.toFixed(3)}`);
} else check("rotated page export produced a file", false, await status());

// ---------- 8. Cropped, offset page
await page.click("#edittext-clear-page");
await page.click("#edittext-undo");
await sleep(100);
listDl();
await upload("input-edittext", resolve(FX, "cropped.pdf"));
await page.waitForSelector("#edittext-viewer:not([hidden])", { timeout: 10000 });
await sleep(600);
await page.$eval("#edittext-value", (el) => { el.value = ""; });
await page.click("#edittext-value");
await page.keyboard.type("CROPPLACE");
r = await overlayRect();
p = at(r, 0.4, 0.5);
await page.mouse.click(p.x, p.y);
await sleep(200);
await page.click("#btn-edittext-export");
const f8 = await nextDownload();
if (f8) {
  const its = await items(f8, 1);
  const hit = its.find((i) => i.s.includes("CROPPLACE"));
  check("cropped/offset page: text placed where clicked (x within 3%)", hit && Math.abs(hit.nx - 0.4) < 0.03, `x=${hit?.nx?.toFixed(3)} want 0.40`);
} else check("cropped page export produced a file", false, await status());

// ---------- 9. Non-Latin text: the user gets a readable message
await page.click("#edittext-clear-page");
await page.click("#edittext-undo");
await sleep(100);
listDl();
await upload("input-edittext", resolve(FX, "normal.pdf"));
await page.waitForSelector("#edittext-viewer:not([hidden])", { timeout: 10000 });
await sleep(500);
await page.$eval("#edittext-value", (el) => { el.value = ""; });
await page.click("#edittext-value");
await page.keyboard.type("स्वीकृत");
r = await overlayRect();
p = at(r, 0.2, 0.6);
await page.mouse.click(p.x, p.y);
await sleep(200);
await page.click("#btn-edittext-export");
await sleep(1500);
const st9 = await status();
check("Hindi text gives a readable error in the status line", /cannot be drawn with the built-in fonts/.test(st9), st9.slice(0, 120));
check("Hindi text does not produce a file", readdirSync(DL).length === 0);
await page.click("#edittext-clear-page");
await page.click("#edittext-undo");
await sleep(100);
await page.click("#edittext-clear-page");
await sleep(150);

// ---------- 10. Re-picking the same file: does it reset the panel?
await page.click("#edittext-clear-page");
await page.click("#edittext-undo");
await sleep(100);
r = await overlayRect();
p = at(r, 0.2, 0.2);
await page.$eval("#edittext-value", (el) => { el.value = "KEEPME"; });
await page.mouse.click(p.x, p.y);
await sleep(150);
const before10 = await sumText();
await upload("input-edittext", resolve(FX, "normal.pdf"));
await sleep(500);
const after10 = await sumText();
check("re-picking the same file reloads it (items cleared, or the user is told)", !after10.includes("2 text item") && !after10.includes("1 text item"), `before: "${before10}" after: "${after10}"`);

// ---------- 11. Font choices export without error
await page.click("#edittext-clear-page");
await sleep(150);
for (const f of ["helvetica-bold", "times", "courier"]) {
  await page.$eval("#edittext-font", (el, v) => { el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); }, f);
  await page.$eval("#edittext-value", (el) => { el.value = ""; });
  await page.click("#edittext-value");
  await page.keyboard.type("FONTCHECK");
  r = await overlayRect();
  p = at(r, 0.1, 0.8);
  await page.mouse.click(p.x, p.y);
  await sleep(150);
  listDl();
  await page.click("#btn-edittext-export");
  const ff = await nextDownload();
  check(`font "${f}" exports and keeps its text`, !!ff && (await plainText(ff, 1)).includes("FONTCHECK"), ff ? "" : await status());
  await page.click("#edittext-clear-page");
  await page.click("#edittext-undo");
  await sleep(100);
}

// ---------- 11b. A blank text item is not counted in the summary
await page.click("#edittext-clear-page"); // clear, but do not undo: undo would bring back earlier items
await sleep(150);
r = await overlayRect();
p = at(r, 0.25, 0.25);
await page.$eval("#edittext-value", (el) => { el.value = "BLANKME"; });
await page.mouse.click(p.x, p.y);
await sleep(150);
await page.$eval(".text-item", () => {});
await page.click(".text-item");
await page.click("#edittext-value", { clickCount: 3 });
await page.keyboard.press("Backspace");
await sleep(150);
check("a text item cleared to blank is not counted in the summary", /0 text item/.test(await sumText()), await sumText());
await page.click("#edittext-clear-page");
await sleep(100);

// ---------- 12. Console and network
check("no console errors across the Edit Text session", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | ").slice(0, 200));
check("no console messages of any type (warnings, logs, info)", allConsole.length === 0, allConsole.slice(0, 3).join(" | ").slice(0, 200));
check("no external network requests", externalRequests.length === 0, externalRequests.slice(0, 2).join(", "));

const failed = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
