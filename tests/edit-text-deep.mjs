// Deep tests for the Edit Text engine (archive 2.0.0): src/engine/pdfTextEdit.js
import * as PDFLib from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
globalThis.window = { PDFLib, requestAnimationFrame: (cb) => setTimeout(cb, 0) };
const { applyTextEdits } = await import("../src/engine/pdfTextEdit.js");

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m); } };
const run = async (pdfBytes, o = {}, extra = {}) => new Uint8Array(await (await applyTextEdits({ pdfBytes, PDFLib, ...o, ...extra })).arrayBuffer());
const blank = async (w = 400, h = 300, n = 1) => { const d = await PDFLib.PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([w, h]); return new Uint8Array(await d.save()); };
// Extract text items with their position in the VISIBLE page (rotation/crop applied), normalized 0..1, top-left origin
async function visibleItems(u8, pageNo = 1) {
  const doc = await pdfjsLib.getDocument({ data: u8.slice(0) }).promise;
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale: 1 });
  const c = await page.getTextContent();
  return c.items.filter(i => i.str.trim()).map(i => {
    const [vx, vy] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
    const m = vp.transform, t = i.transform;
    const a = m[0] * t[0] + m[2] * t[1];
    const b = m[1] * t[0] + m[3] * t[1];
    return { s: i.str, nx: vx / vp.width, ny: vy / vp.height, size: i.height || Math.abs(i.transform[3]), angle: (Math.atan2(b, a) * 180) / Math.PI, width: i.width };
  });
}
const plainItems = async (u8, pageNo = 1) => (await visibleItems(u8, pageNo)).map(i => i.s).join(" ");
const throws = async (fn, re) => { try { await fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

// 1. Placement on a plain page: normalized top-left (0.2, 0.1) lands at visible (0.2, 0.1)
let out = await run(await blank(400, 300), { texts: [{ pageIndex: 0, x: 0.2, y: 0.1, text: "HELLO", fontSize: 20 }] });
let it = (await visibleItems(out)).find(i => i.s === "HELLO");
ok(!!it, "text is found on the page");
ok(it && Math.abs(it.nx - 0.2) < 0.01, `x placement correct: wanted 0.20 got ${it?.nx?.toFixed(3)}`);
// The top of the glyph box should sit near y = 0.1 (baseline is one font-size below the top edge)
ok(it && Math.abs(it.ny - (0.1 + 20 / 300)) < 0.02, `y placement correct: wanted baseline ~${(0.1 + 20/300).toFixed(3)} got ${it?.ny?.toFixed(3)}`);

// 2. Multi-line: lines are 1.2 x size apart
out = await run(await blank(400, 300), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "LINE1\nLINE2", fontSize: 20 }] });
const ml = await visibleItems(out);
const l1 = ml.find(i => i.s === "LINE1"), l2 = ml.find(i => i.s === "LINE2");
ok(l1 && l2, "both lines of a two-line text are present");
ok(l1 && l2 && Math.abs((l2.ny - l1.ny) * 300 - 24) < 1.5, `line spacing is 1.2 x size (got ${l1 && l2 ? ((l2.ny - l1.ny) * 300).toFixed(1) : "n/a"} pt, want 24)`);

// 3. Whiteout drawn, text beneath stays (documented limit: cover, not removal)
out = await run(await (async () => { const d = await PDFLib.PDFDocument.create(); const f = await d.embedFont(PDFLib.StandardFonts.Helvetica); d.addPage([400,300]).drawText("UNDER", { x: 40, y: 200, size: 24, font: f }); return d.save(); })(),
  { whiteouts: { 0: [{ x: 0.05, y: 0.2, w: 0.5, h: 0.2 }] } });
ok((await plainItems(out)).includes("UNDER"), "whiteout leaves the text layer intact (cover, not redaction)");

// 4. Fonts: each key works; unknown key falls back to Helvetica
for (const f of ["helvetica", "helvetica-bold", "times", "courier", "nonsense"]) {
  out = await run(await blank(), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "FontTest", font: f, fontSize: 12 }] });
  ok((await plainItems(out)).includes("FontTest"), `font "${f}" renders extractable text`);
}

// 5. Characters the standard fonts cannot encode: what happens?
let err = null;
try { await run(await blank(), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "पृष्ठ", font: "helvetica" }] }); } catch (e) { err = e.message; }
ok(!!err, `Hindi text is refused (not silently drawn as boxes): "${(err || "no error").slice(0, 110)}"`);
ok(err && /cannot be drawn with the built-in fonts/.test(err) && /Page 1, text "/.test(err), `unsupported character names the page and the text: "${(err || "").slice(0, 120)}"`);
err = null;
try { await run(await blank(), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "Total ₹500", font: "helvetica" }] }); } catch (e) { err = e.message; }
ok(!!err, `rupee sign is refused: "${(err || "no error").slice(0, 110)}"`);

// 6. Silent drops: blank text and bad page index are skipped without any error
const skips = [];
out = await run(await blank(), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "   " }, { pageIndex: 9, x: 0.1, y: 0.1, text: "ghost" }] }, { onSkip: (sk) => skips.push(sk) });
ok(out.length > 0 && !(await plainItems(out)).includes("ghost"), "invalid page index is not drawn, and the file is still saved");
ok(skips.some(sk => sk.kind === "text" && sk.page === 10 && /does not exist/.test(sk.reason)), `invalid page is reported: ${JSON.stringify(skips)}`);
ok(skips.some(sk => sk.kind === "text" && sk.page === 1 && /empty/.test(sk.reason)), "blank text is reported as skipped");
const blankOut = await run(await blank(), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "   " }] });
ok((await visibleItems(blankOut)).length === 0, "blank text draws nothing and raises no error");

// 7. Rotation: a page rotated 90 degrees. Requested visible top-left should land at visible top-left.
const rot = await PDFLib.PDFDocument.create(); const rf = await rot.embedFont(PDFLib.StandardFonts.Helvetica);
rot.addPage([400, 300]).setRotation(PDFLib.degrees(90));
const rotBytes = await rot.save();
out = await run(rotBytes, { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "ROT", fontSize: 16 }] });
it = (await visibleItems(out)).find(i => i.s === "ROT");
ok(!!it, "text on a rotated page is extractable");
ok(it && Math.abs(it.nx - 0.1) < 0.02 && Math.abs(it.ny - (0.1 + 16 / 400)) < 0.03, `rotated page: text lands where requested (wanted x≈0.10 y≈0.14, got x=${it?.nx?.toFixed(3)} y=${it?.ny?.toFixed(3)})`);
ok(it && Math.abs(it.angle) < 1, `rotated page: text reads upright on screen (angle ${it?.angle?.toFixed(1)})`);

// 8. Non-zero MediaBox origin: visible placement must still match
const off = await PDFLib.PDFDocument.create(); const offPage = off.addPage([400, 300]); offPage.setMediaBox(-100, -50, 400, 300);
out = await run(await off.save(), { texts: [{ pageIndex: 0, x: 0.2, y: 0.2, text: "OFFSET", fontSize: 14 }] });
it = (await visibleItems(out)).find(i => i.s === "OFFSET");
ok(it && Math.abs(it.nx - 0.2) < 0.02, `offset MediaBox: x placement correct (wanted 0.20 got ${it?.nx?.toFixed(3)})`);

// 9. Whiteout coordinates are clamped and zero-size boxes do not crash
out = await run(await blank(), { whiteouts: { 0: [{ x: 0.9, y: 0.9, w: 5, h: 5 }, { x: 0.1, y: 0.1, w: 0, h: 0 }] } });
ok(out.length > 0, "oversize and zero-size whiteouts do not crash");

// 10. Font size is clamped to 6..144
out = await run(await blank(), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "BIG", fontSize: 9999 }, { pageIndex: 0, x: 0.1, y: 0.5, text: "tiny", fontSize: 1 }] });
const sizes = await visibleItems(out);
ok(sizes.find(i => i.s === "BIG")?.size <= 144.5, `oversize font clamped (height ${sizes.find(i => i.s === "BIG")?.size?.toFixed(1)})`);
ok(sizes.find(i => i.s === "tiny")?.size >= 5.5, `tiny font raised to minimum (height ${sizes.find(i => i.s === "tiny")?.size?.toFixed(1)})`);

// 11. Metadata is cleared
const md = await PDFLib.PDFDocument.create(); md.setAuthor("Jane Secret"); md.addPage();
out = await run(await md.save(), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "x" }] });
const mdOut = await PDFLib.PDFDocument.load(out, { updateMetadata: false });
ok(!mdOut.getAuthor(), "author metadata is stripped");

// 12. Encrypted and corrupt inputs
ok(await throws(() => run(new TextEncoder().encode("%PDF-1.7\ntrailer\n<< /Encrypt 1 0 R >>\n%%EOF"), { texts: [{ pageIndex: 0, x: 0, y: 0, text: "a" }] }), /encrypted/), "encrypted PDF is refused");
ok(await throws(() => run(new TextEncoder().encode("garbage"), { texts: [{ pageIndex: 0, x: 0, y: 0, text: "a" }] })), "corrupt bytes throw");

// 13. Scale: 300 text items and 300 whiteouts in one pass
const texts = Array.from({ length: 300 }, (_, i) => ({ pageIndex: 0, x: 0.05, y: (i % 90) / 100, text: `T${i}`, fontSize: 8 }));
const whites = Array.from({ length: 300 }, (_, i) => ({ x: 0.5, y: (i % 90) / 100, w: 0.1, h: 0.01 }));
const t0 = Date.now();
out = await run(await blank(400, 1000), { texts, whiteouts: { 0: whites } });
ok(Date.now() - t0 < 8000, `300 texts + 300 whiteouts in ${Date.now() - t0} ms`);
ok((await visibleItems(out)).length >= 300, "all 300 text items present");

// 14. Rotation sweep: all four /Rotate values, with a crop box and an offset origin
for (const r of [0, 90, 180, 270]) {
  const d = await PDFLib.PDFDocument.create();
  const pg = d.addPage([400, 300]);
  pg.setMediaBox(-40, -20, 400, 300);
  pg.setCropBox(-30, -10, 300, 200);
  pg.setRotation(PDFLib.degrees(r));
  const bytes = await d.save();
  const probe = { x: 0.3, y: 0.25 };
  const o = await run(bytes, { texts: [{ pageIndex: 0, x: probe.x, y: probe.y, text: "SWEEP", fontSize: 12 }] });
  const hit = (await visibleItems(o)).find(i => i.s === "SWEEP");
  // visible placement is the top-left of the glyph box; allow a little more room for the glyph ascent
  ok(hit && Math.abs(hit.nx - probe.x) < 0.03 && Math.abs(hit.ny - (probe.y + 12 / (r % 180 ? 300 : 200))) < 0.05,
     `rotation ${r}: placed where requested (want x≈${probe.x} y≈${probe.y}, got x=${hit?.nx?.toFixed(3)} y=${hit?.ny?.toFixed(3)})`);
  ok(hit && Math.abs(hit.angle) < 1, `rotation ${r}: reads upright (angle ${hit?.angle?.toFixed(1)})`);
}

// 15. Wrapping: long text stays on the page and keeps every word, in order
const longText = "This is a long line of text that should wrap across several lines at the right edge of the page so none of it runs off";
out = await run(await blank(400, 300), { texts: [{ pageIndex: 0, x: 0.3, y: 0.1, text: longText, fontSize: 12 }] });
const wrapped = (await visibleItems(out)).filter(i => i.width !== undefined);
const rights = wrapped.map(i => i.nx + i.width / 400);
const lineCount = new Set(wrapped.map(i => Math.round(i.ny * 300))).size;
ok(lineCount >= 3, `long text wraps onto several lines (${lineCount} lines)`);
ok(Math.max(...rights) <= 1.0005, `no wrapped line runs past the right edge (max right edge ${Math.max(...rights).toFixed(3)})`);
const words = (await visibleItems(out)).map(i => i.s).join(" ").split(/\s+/).filter(Boolean).join(" ");
ok(words.replace(/\s+/g, " ") === longText.replace(/\s+/g, " "), "every word survives wrapping, in order");
// a single word wider than the page is broken by characters, not lost
const huge = "W".repeat(120);
out = await run(await blank(400, 300), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: huge, fontSize: 14 }] });
ok((await visibleItems(out)).map(i => i.s).join("").length === 120, "an over-wide word is broken by characters, not dropped");
// existing line breaks are kept
out = await run(await blank(400, 300), { texts: [{ pageIndex: 0, x: 0.1, y: 0.1, text: "ONE\nTWO", fontSize: 14 }] });
const br = await visibleItems(out);
ok(br.some(i => i.s === "ONE") && br.some(i => i.s === "TWO") && br.find(i => i.s === "TWO").ny > br.find(i => i.s === "ONE").ny, "explicit line breaks are kept");
// 16. Lines that would fall below the bottom edge are not drawn, and the user is told
const skipsB = [];
out = await run(await blank(400, 300), { texts: [{ pageIndex: 0, x: 0.1, y: 0.9, text: "L1\nL2\nL3\nL4", fontSize: 20 }] }, { onSkip: sk => skipsB.push(sk) });
const bottomItems = (await visibleItems(out)).map(i => i.s);
ok(bottomItems.includes("L1") && !bottomItems.includes("L4"), `lines below the page are not drawn (drew: ${bottomItems.join(",")})`);
ok(skipsB.some(sk => /past the bottom/.test(sk.reason)), `the cut-off lines are reported: ${JSON.stringify(skipsB.map(x => x.reason))}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
