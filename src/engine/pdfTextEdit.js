// VaultPDF Local Text Edit & Whiteout Engine
// Supports adding vector text (Helvetica, Helvetica Bold, Times Roman, Courier)
// and whiteout boxes directly onto PDF pages 100% offline using pdf-lib.

import { assertNotEncrypted } from "./pdfOps.js";
import { t as tr } from "./i18n.js";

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


/** Turns pdf-lib's encoding error into a message that names the page, the text and the character. */
function unsupportedCharacterError(err, content, idx, font) {
  if (!/WinAnsi|encode/i.test(String(err && err.message))) return err;
  const bad = [...content].find((ch) => {
    try { font.encodeText(ch); return false; } catch { return true; }
  });
  const snippet = content.length > 24 ? content.slice(0, 24) + "…" : content;
  return new Error(`Page ${idx + 1}, text "${snippet}": "${bad ?? "?"}" cannot be drawn with the built-in fonts. Use Latin letters and common symbols, or remove that character.`);
}

/**
 * Splits text into lines no wider than maxWidth (in points). Breaks at spaces; a single word
 * wider than the line is broken by characters. Existing line breaks are kept.
 */
function wrapLines(content, font, size, maxWidth) {
  const out = [];
  for (const para of content.split(/\r?\n/)) {
    if (!para) { out.push(""); continue; }
    const words = para.split(" ");
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) { line = candidate; continue; }
      if (line) out.push(line);
      // a word longer than the whole line is broken by characters
      let chunk = "";
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) { out.push(chunk); chunk = ch; }
        else chunk += ch;
      }
      line = chunk;
    }
    out.push(line);
  }
  return out;
}

/**
 * Maps the visible page (what the user sees: crop box, /Rotate applied) to PDF user space.
 * Coordinates in: normalized 0..1 with a top-left origin, relative to the visible page.
 * Works for rotations of 0, 90, 180 and 270 degrees and for any MediaBox/CropBox origin.
 */
function pageMapper(page) {
  const crop = page.getCropBox();
  const cw = crop.width;
  const ch = crop.height;
  const rot = ((Math.round(page.getRotation().angle / 90) * 90) % 360 + 360) % 360;
  const dispW = rot % 180 === 0 ? cw : ch;
  const dispH = rot % 180 === 0 ? ch : cw;
  // display point (top-left, y down, in points) -> crop-frame top-left point (y down)
  const toCrop = (px, py) => {
    if (rot === 90) return [py, ch - px];
    if (rot === 180) return [cw - px, ch - py];
    if (rot === 270) return [cw - py, px];
    return [px, py];
  };
  // crop-frame top-left point -> PDF user space (y up, with the crop origin)
  const toUser = ([X, Y]) => [crop.x + X, crop.y + (ch - Y)];
  const toPdf = (px, py) => toUser(toCrop(px, py));
  return {
    dispW,
    dispH,
    rot,
    // normalized visible point -> user space point
    point(u, v) { return toPdf(clamp01(u) * dispW, clamp01(v) * dispH); },
    // display offset (in points) starting at a display point -> user space point
    offset(u, v, dx, dy) { return toPdf(clamp01(u) * dispW + dx, clamp01(v) * dispH + dy); },
    // axis-aligned user-space box that covers a normalized visible rectangle
    box(x, y, w, h) {
      const corners = [
        toPdf(clamp01(x) * dispW, clamp01(y) * dispH),
        toPdf((clamp01(x) + clamp01(w)) * dispW, clamp01(y) * dispH),
        toPdf(clamp01(x) * dispW, (clamp01(y) + clamp01(h)) * dispH),
        toPdf((clamp01(x) + clamp01(w)) * dispW, (clamp01(y) + clamp01(h)) * dispH)
      ];
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    },
    // angle (degrees, counter-clockwise) that makes text read left-to-right on the visible page
    textAngle() {
      const a = toPdf(0, 0), b = toPdf(1, 0);
      return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    }
  };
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
 * @param {(skip: {kind:string, page:number, reason:string}) => void} [opts.onSkip]
 *        Called for every item that is not drawn (blank text, page that does not exist),
 *        so the UI can report it instead of dropping it silently.
 */
export async function applyTextEdits({
  pdfBytes,
  PDFLib,
  whiteouts = {},
  texts = [],
  stripMetadata = true,
  onSkip = () => {}
}) {
  if (!PDFLib) throw new Error(tr("m_pdf_lib_is_not_0a8c74"));
  const u8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  assertNotEncrypted(u8);

  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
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
    if (!Number.isInteger(idx) || idx < 0 || idx >= pages.length) {
      onSkip({ kind: "whiteout", page: idx + 1, reason: tr("m_the_page_does_not_b8dd4e") });
      continue;
    }
    const page = pages[idx];
    const map = pageMapper(page);
    for (const b of boxes || []) {
      const r = map.box(b.x, b.y, b.w, b.h);
      page.drawRectangle({
        ...r,
        color: hexToRgb(b.color || "#ffffff", rgb)
      });
    }
  }

  // 2. Draw vector text items (with optional white background box)
  for (const t of texts) {
    const idx = Number(t.pageIndex);
    const content = String(t.text || "");
    if (!Number.isInteger(idx) || idx < 0 || idx >= pages.length) {
      onSkip({ kind: "text", page: idx + 1, reason: tr("m_the_page_does_not_b8dd4e") });
      continue;
    }
    if (!content.trim()) {
      onSkip({ kind: "text", page: idx + 1, reason: tr("m_the_text_is_empty_183742") });
      continue;
    }

    const page = pages[idx];
    const map = pageMapper(page);
    const font = await getFont(t.font);
    const size = Math.max(6, Math.min(144, Number(t.fontSize) || 14));
    const nx = clamp01(t.x);
    const ny = clamp01(t.y);
    const lineHeight = size * 1.2;
    const angle = map.textAngle();

    let lines;
    try {
      // Wrap at the right edge of the visible page, so long text never runs off the page
      const maxWidthPt = Math.max(size, map.dispW * (1 - nx) - 4);
      lines = wrapLines(content, font, size, maxWidthPt);
    } catch (err) {
      throw unsupportedCharacterError(err, content, idx, font);
    }
    // Lines whose baseline would fall below the bottom edge are not drawn, and are reported
    const bottomPt = map.dispH * ny + size;
    const fits = [];
    lines.forEach((line, i) => {
      const yPos = bottomPt + i * lineHeight;
      if (yPos <= map.dispH + 0.5) fits.push(line);
      else if (i === fits.length) onSkip({ kind: "text", page: idx + 1, reason: "part of the text runs past the bottom of the page" });
    });
    lines.length = 0;
    lines.push(...fits);

    // Text is positioned in visible-page points: first baseline one font size below the top edge
    const drawLine = (line, lineIdx) => {
      const [bx, by] = map.offset(nx, ny, 0, size + lineIdx * lineHeight);
      return { x: bx, y: by };
    };

    try {
      if (t.bg) {
        let maxW = 0;
        for (const line of lines) {
          maxW = Math.max(maxW, font.widthOfTextAtSize(line, size));
        }
        const padX = 3;
        const padY = 2;
        const boxH = lines.length * lineHeight + padY * 2;
        const r = map.box(nx, ny, (maxW + padX * 2) / map.dispW, boxH / map.dispH);
        page.drawRectangle({ ...r, color: rgb(1, 1, 1) });
      }

      const color = hexToRgb(t.color || "#0f172a", rgb);
      lines.forEach((line, lineIdx) => {
        if (!line) return;
        const p = drawLine(line, lineIdx);
        page.drawText(line, { x: p.x, y: p.y, size, font, color, rotate: degrees(angle) });
      });
    } catch (err) {
      throw unsupportedCharacterError(err, content, idx, font);
    }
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
