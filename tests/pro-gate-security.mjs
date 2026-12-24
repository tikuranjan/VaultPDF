// Security regression: with the shipped configuration (gate on, no Polar organization ID),
// a correctly formatted but invented key must NOT unlock Pro.
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { createServer } from "http";
import { readFileSync, existsSync, statSync } from "fs";
import { join, extname, resolve } from "path";
const ROOT = resolve(new URL(".", import.meta.url).pathname, "..");
const T = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff": "font/woff" };
const srv = createServer((req, res) => { const p = join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname)); if (!p.startsWith(ROOT) || !existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": T[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p)); });
await new Promise(r => srv.listen(0, r));
const port = srv.address().port;
const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), headless: true, args: chromium.args });
const page = await browser.newPage();
await page.goto(`http://localhost:${port}/src/studio/studio.html`, { waitUntil: "networkidle0" });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const locked = () => page.$eval("#panel-redact", el => el.classList.contains("is-pro-locked"));
ok(await locked(), "Redact (a Pro tool) is locked before any key is entered");
ok(!(await page.$eval("#panel-edittext", el => el.classList.contains("is-pro-locked"))), "Edit Text is free, not locked");
await page.click('button.tab[data-tab="settings"]');
await page.click("#pro-key"); await page.keyboard.type("POLAR-TEST-1234-ABCD");
await page.click("#btn-pro-check"); await new Promise(r => setTimeout(r, 600));
ok(await locked(), "an invented, correctly formatted key does not unlock Redact");
ok(!/unlocked/i.test(await page.$eval("#status-pro", e => e.textContent)), "the activation status does not claim Pro is unlocked");
await browser.close(); srv.close();
console.log(fails ? `${fails} failed` : "all security checks passed"); process.exit(fails ? 1 : 0);
