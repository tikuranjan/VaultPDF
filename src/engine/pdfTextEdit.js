// VaultPDF Local Text Edit & Whiteout Engine
// Supports adding vector text (Helvetica, Helvetica Bold, Times Roman, Courier)
// and whiteout boxes directly onto PDF pages 100% offline using pdf-lib.

import { assertNotEncrypted } from "./pdfOps.js";

function hexToRgb(hex, rgbFn) {
  const clean = String(hex || "#000000").replace("#", "").trim();
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean.padEnd(6, "0").slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return rgbFn(0, 0, 0);
  return rgbFn(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/**
 * Applies whiteout rectangles and vector text items to a PDF.
 * All coordinates are normalized (0..1) relative to the visible page (top-left origin).
 *
 * @param {object} opts
 * @param {ArrayBuffer|Uint8Array} opts.pdfBytes
 * @param {object} opts.PDFLib
 * @param {Object<number, Array<{x,y,w,h,color?:string}>>} [opts.whiteouts]
 * @param {Array<{pageIndex:number, x:number, y:number, text:string, fontSize?:number, color?:string, font?:string, bg?:boolean}>} [opts.texts]
 * @param {boolean} [opts.stripMetadata=true]
 */
export async function applyTextEdits({
  pdfBytes,
  PDFLib,
  whiteouts = {},
  texts = [],
  stripMetadata = true
}) {
  if (!PDFLib) throw new Error("pdf-lib is not loaded. Reload the extension.");
  const u8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  assertNotEncrypted(u8);

  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.load(u8, { ignoreEncryption: true });
  const pages = doc.getPages();

  const fontMap = {
    helvetica: StandardFonts.Helvetica,
    "helvetica-bold": StandardFonts.HelveticaBold,
    times: StandardFonts.TimesRoman,
    courier: StandardFonts.Courier
  };
  const embeddedFonts = new Map();
  async function getFont(key) {
    const k = fontMap[key] ? key : "helvetica";
    if (!embeddedFonts.has(k)) {
      embeddedFonts.set(k, await doc.embedFont(fontMap[k]));
    }
    return embeddedFonts.get(k);
  }

  // 1. Draw whiteout rectangles first so text sits cleanly on top
  for (const [pageKey, boxes] of Object.entries(whiteouts)) {
    const idx = Number(pageKey);
    if (!Number.isInteger(idx) || idx < 0 || idx >= pages.length) continue;
    const page = pages[idx];
    const { width: pw, height: ph } = page.getSize();
    for (const b of boxes || []) {
      const w = clamp01(b.w) * pw;
      const h = clamp01(b.h) * ph;
      const x = clamp01(b.x) * pw;
      const y = ph - clamp01(b.y) * ph - h;
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: hexToRgb(b.color || "#ffffff", rgb)
      });
    }
  }

  // 2. Draw vector text items (with optional white background box)
  for (const t of texts) {
    const idx = Number(t.pageIndex);
    const content = String(t.text || "");
    if (!content.trim() || !Number.isInteger(idx) || idx < 0 || idx >= pages.length) continue;

    const page = pages[idx];
    const { width: pw, height: ph } = page.getSize();
    const font = await getFont(t.font);
    const size = Math.max(6, Math.min(144, Number(t.fontSize) || 14));
    const lines = content.split(/\r?\n/);
    const lineHeight = size * 1.2;

    const x = clamp01(t.x) * pw;
    const topY = ph - clamp01(t.y) * ph;

    if (t.bg) {
      let maxW = 0;
      for (const line of lines) {
        maxW = Math.max(maxW, font.widthOfTextAtSize(line, size));
      }
      const padX = 3;
      const padY = 2;
      const boxH = lines.length * lineHeight + padY * 2;
      page.drawRectangle({
        x: Math.max(0, x - padX),
        y: topY - boxH + padY,
        width: maxW + padX * 2,
        height: boxH,
        color: rgb(1, 1, 1)
      });
    }

    const color = hexToRgb(t.color || "#0f172a", rgb);
    lines.forEach((line, lineIdx) => {
      if (!line) return;
      const baselineY = topY - size - lineIdx * lineHeight;
      page.drawText(line, { x, y: baselineY, size, font, color });
    });
  }

  if (stripMetadata) {
    doc.setTitle("");
    doc.setAuthor("");
    doc.setSubject("");
    doc.setKeywords([]);
    doc.setCreator("VaultPDF");
    doc.setProducer("VaultPDF");
  }

  const outBytes = await doc.save();
  return new Blob([outBytes], { type: "application/pdf" });
}
