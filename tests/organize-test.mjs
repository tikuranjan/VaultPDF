import * as PDFLib from "pdf-lib";
globalThis.window = { PDFLib };
const { organizePdf } = await import("../src/engine/pdfOps.js");
const d = await PDFLib.PDFDocument.create();
for (let i = 1; i <= 4; i++) d.addPage([300, 300]).drawText(`P${i}`, { x: 20, y: 150, size: 30 });
d.getPage(1).setRotation(PDFLib.degrees(90)); // page 2 starts rotated
const bytes = await d.save();
// Order: page 4, page 1 rotated 90, page 2 rotated 270 (adds to existing 90 -> 0), page 4 again
const out = await organizePdf(bytes, [{index:3},{index:0,rotate:90},{index:1,rotate:270},{index:3}]);
const r = await PDFLib.PDFDocument.load(new Uint8Array(await out.arrayBuffer()));
console.log("pages:", r.getPageCount(), "(expected 4)");
console.log("rotations:", r.getPages().map(p => p.getRotation().angle), "expected [0,90,0,0]");
try { await organizePdf(bytes, [{index:9}]); } catch(e) { console.log("bad index:", e.message); }
try { await organizePdf(bytes, []); } catch(e) { console.log("empty:", e.message); }
