import { createRequire } from "module";
import { readFileSync } from "fs";
import * as PDFLib from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { redactAndSign } from "../src/engine/pdfRedactSign.js";

// Minimal OffscreenCanvas polyfill backed by @napi-rs/canvas
globalThis.OffscreenCanvas = class {
  constructor(w, h) { this.c = createCanvas(w, h); this.width = w; this.height = h; }
  getContext() { return this.c.getContext("2d"); }
  async convertToBlob({ type, quality }) {
    const buf = type === "image/png" ? this.c.toBuffer("image/png")
      : this.c.encodeSync ? this.c.encodeSync("jpeg", Math.round((quality ?? 0.9) * 100))
      : this.c.toBuffer("image/jpeg");
    return new Blob([buf], { type });
  }
};

// Build a test PDF: page 1 has a secret, page 2 has public text
const doc = await PDFLib.PDFDocument.create();
const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
const p1 = doc.addPage([612, 792]);
p1.drawText("SECRET ACCOUNT 9876543210", { x: 72, y: 700, size: 24, font });
p1.drawText("Header public line", { x: 72, y: 740, size: 14, font });
const p2 = doc.addPage([612, 792]);
p2.drawText("PUBLIC PAGE TEXT", { x: 72, y: 700, size: 24, font });
const pdfBytes = await doc.save();

// Redact only the secret line on page 1. Coordinates are normalized, top-left origin.
const top = (792 - 724) / 792, h = 34 / 792;
const res = await redactAndSign({
  pdfBytes, pdfjsLib, PDFLib,
  redactions: { 0: [{ x: 60 / 612, y: top, w: 380 / 612, h }] },
});
const outBytes = new Uint8Array(await res.blob.arrayBuffer());
console.log("rasterized pages:", res.rasterizedPages, "output bytes:", outBytes.length);

// Extract text from the output with PDF.js
const out = await pdfjsLib.getDocument({ data: outBytes }).promise;
for (let i = 1; i <= out.numPages; i++) {
  const page = await out.getPage(i);
  const tc = await page.getTextContent();
  console.log(`page ${i} text:`, JSON.stringify(tc.items.map(t => t.str).join(" ")));
}

// Visual check: render page 1 to PNG and save it
const pg = await out.getPage(1);
const vp = pg.getViewport({ scale: 1 });
const cv = createCanvas(vp.width, vp.height);
await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
import("fs").then(fs => fs.writeFileSync("page1.png", cv.toBuffer("image/png")));
