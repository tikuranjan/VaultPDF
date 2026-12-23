// VaultPDF page numbers & watermarks (pdf-lib, fully offline).
// Text uses the standard Helvetica font, which every PDF viewer already has, so no font file is embedded.
import { assertNotEncrypted } from "./pdfOps.js";
import { createTextFaces } from "./pdfText.js";

const POSITIONS = ["bottom-center", "bottom-right", "bottom-left", "top-center", "top-right", "top-left"];
const MARGIN = 28;

/**
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {object} opts
 * @param {object} [opts.numbers]   { position, format: "{n} of {total}", size, startAt, skipFirst }
 * @param {object} [opts.watermark] { text, size, opacity, angle, color: [r,g,b] 0..1 }
 */
export async function stampPdf(bytes, { numbers = null, watermark = null, fonts = {} } = {}) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error("pdf-lib is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);
  if (!numbers && !(watermark && watermark.text)) throw new Error("Choose page numbers, a watermark, or both.");
  if (numbers && !POSITIONS.includes(numbers.position)) throw new Error("Unknown page-number position.");

  const doc = await PDFDocument.load(u8, { ignoreEncryption: true, updateMetadata: false });
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const text = await createTextFaces(doc, helvetica, fonts);
  const pages = doc.getPages();
  const total = pages.length;

  pages.forEach((page, i) => {
    const { width: w, height: h } = page.getSize();

    if (watermark && watermark.text) {
      const size = clamp(Number(watermark.size) || 64, 8, 300);
      const opacity = clamp(Number(watermark.opacity) || 0.18, 0.02, 1);
      const angle = Number(watermark.angle ?? 45);
      const wmText = String(watermark.text).slice(0, 120);
      const tw = text.width(wmText, size);
      const rad = (angle * Math.PI) / 180;
      // Text is drawn from its start point along the baseline, so shift the start back from the page centre
      const x = w / 2 - (tw / 2) * Math.cos(rad);
      const y = h / 2 - (tw / 2) * Math.sin(rad) - size / 3;
      const color = watermark.color ? rgb(...watermark.color) : rgb(0.5, 0.5, 0.5);
      text.draw(page, wmText, { x, y, size, color, opacity, rotate: angle });
    }

    if (numbers && !(numbers.skipFirst && i === 0)) {
      const n = (numbers.startAt ?? 1) + i;
      const label = String(numbers.format || "{n}")
        .replace("{n}", numerals(String(n), numbers.numerals))
        .replace("{total}", numerals(String((numbers.startAt ?? 1) + total - 1), numbers.numerals));
      const size = clamp(Number(numbers.size) || 10, 6, 24);
      const tw = text.width(label, size);
      const [v, hz] = numbers.position.split("-");
      const y = v === "top" ? h - MARGIN - size : MARGIN;
      const x = hz === "center" ? (w - tw) / 2 : hz === "right" ? w - MARGIN - tw : MARGIN;
      text.draw(page, label, { x, y, size, color: rgb(0.25, 0.25, 0.25) });
    }
  });

  const out = await doc.save({ updateFieldAppearances: false });
  return new Blob([out], { type: "application/pdf" });
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// Digit sets: Western (default), Devanagari (०-९), Tamil (௦-௯)
const DIGITS = {
  western: "0123456789",
  devanagari: "०१२३४५६७८९",
  tamil: "௦௧௨௩௪௫௬௭௮௯"
};
export function numerals(text, set = "western") {
  const table = DIGITS[set] || DIGITS.western;
  return String(text).replace(/[0-9]/g, (d) => table[Number(d)]);
}
export { POSITIONS };
