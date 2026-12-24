// VaultPDF Watermark & Page/Bates Numbering Engine (100% offline via pdf-lib)

import { assertNotEncrypted } from "./pdfOps.js";
import { t as tr } from "./i18n.js";

function hexToRgb(hex, rgbFn) {
  const clean = String(hex || "#64748b").replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return rgbFn(0.4, 0.45, 0.55);
  return rgbFn(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export async function applyWatermarkAndNumbers(pdfBytes, PDFLib, {
  watermarkText = "",
  watermarkOpacity = 0.22,
  watermarkSize = 42,
  watermarkColor = "#dc2626",
  watermarkAngle = 45,
  addPageNumbers = false,
  pageNumberPos = "bottom-center",
  batesPrefix = "",
  startNumber = 1
} = {}) {
  if (!PDFLib) throw new Error(tr("m_pdf_lib_is_not_0a8c74"));
  const u8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  assertNotEncrypted(u8);

  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
  const doc = await PDFDocument.load(u8, { ignoreEncryption: true });
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;
  const wm = String(watermarkText || "").trim();
  const wmCol = hexToRgb(watermarkColor, rgb);
  const opacity = Math.max(0.05, Math.min(1, Number(watermarkOpacity) || 0.22));
  const size = Math.max(10, Math.min(120, Number(watermarkSize) || 42));
  const angle = Number.isFinite(Number(watermarkAngle)) ? Number(watermarkAngle) : 45;
  const start = Math.max(1, parseInt(startNumber, 10) || 1);

  pages.forEach((page, i) => {
    const { width, height } = page.getSize();

    if (wm) {
      const textW = fontBold.widthOfTextAtSize(wm, size);
      const rad = (angle * Math.PI) / 180;
      const x = width / 2 - (textW / 2) * Math.cos(rad);
      const y = height / 2 - (textW / 2) * Math.sin(rad);
      page.drawText(wm, {
        x,
        y,
        size,
        font: fontBold,
        color: wmCol,
        opacity,
        rotate: degrees(angle)
      });
    }

    if (addPageNumbers) {
      const num = start + i;
      const label = batesPrefix.trim()
        ? `${batesPrefix.trim()}${String(num).padStart(4, "0")}`
        : `Page ${num} of ${start + total - 1}`;
      const numSize = 10;
      const w = fontReg.widthOfTextAtSize(label, numSize);
      const margin = 24;
      let nx = (width - w) / 2;
      let ny = margin;
      if (pageNumberPos === "bottom-right") { nx = width - w - margin; ny = margin; }
      else if (pageNumberPos === "top-right") { nx = width - w - margin; ny = height - margin - numSize; }
      page.drawText(label, { x: nx, y: ny, size: numSize, font: fontReg, color: rgb(0.25, 0.3, 0.38) });
    }
  });

  const outBytes = await doc.save();
  return new Blob([outBytes], { type: "application/pdf" });
}
