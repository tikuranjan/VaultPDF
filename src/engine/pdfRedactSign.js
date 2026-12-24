import { t as tr } from "./i18n.js";
import { stripPageAnnotations } from "./pdfOps.js";
// VaultPDF Redaction & Signature Engine
//
// Permanent redaction, per blueprint section 5.1:
//   1. Redaction boxes are normalized (x, y, w, h) in 0..1, relative to the
//      page as the user sees it (after rotation), origin at top-left.
//   2. Only pages containing at least one box are rasterized.
//   3. Each such page is rendered with PDF.js at 200 DPI onto an OffscreenCanvas.
//   4. Solid #000000 is painted over every box.
//   5. The flattened page is embedded as an image and replaces the original page.
//      Untouched pages stay as original vector pages.
//
// Why rasterize: a black rectangle drawn over text leaves the text layer intact.
// Only a flattened image removes it. Copy/search on a redacted page returns nothing.

const REDACT_DPI = 200;
const PDF_POINTS_PER_INCH = 72;
const BOX_PAD_PX = 2; // extra pixels on each side so anti-aliased glyph edges are covered

/**
 * @param {object} opts
 * @param {ArrayBuffer} opts.pdfBytes           Source PDF bytes.
 * @param {object}      opts.pdfjsLib           PDF.js module (bundled lib/pdf.min.mjs).
 * @param {object}      opts.PDFLib             pdf-lib global (window.PDFLib).
 * @param {Object<number, Array<{x,y,w,h}>>} opts.redactions
 *        Map of 0-based page index -> boxes in normalized page coordinates.
 * @param {Array<{pageIndex, x, y, w, h, bytes, type:'png'|'jpg'}>} [opts.stamps]
 *        Signature or image stamps, normalized to the page. Drawn last, so they
 *        survive on rasterized pages too. Bytes are PNG or JPEG.
 * @param {boolean} [opts.stripMetadata=true]
 * @returns {Promise<{blob: Blob, rasterizedPages: number[]}>}
 */
export async function redactAndSign({
  pdfBytes,
  pdfjsLib,
  PDFLib,
  redactions = {},
  stamps = [],
  stripMetadata = true
}) {
  if (!PDFLib) throw new Error(tr("m_pdf_lib_is_not_cf07d3"));
  if (!pdfjsLib) throw new Error(tr("m_pdf_js_is_not_32ead6"));

  const { PDFDocument, degrees } = PDFLib;
  const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const pageCount = src.getPageCount();

  const redactPages = Object.keys(redactions)
    .map(Number)
    .filter((i) => i >= 0 && i < pageCount && (redactions[i] || []).length > 0)
    .sort((a, b) => a - b);
  const redactSet = new Set(redactPages);

  // Only render with PDF.js when there is something to rasterize.
  let pdfJsDoc = null;
  if (redactPages.length) {
    try {
      pdfJsDoc = await pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;
    } catch (err) {
      if (err?.name === "PasswordException") {
        throw new Error(tr("m_this_pdf_is_password_3af1e6"));
      }
      throw err;
    }
  }

  let out;
  try {
    out = await PDFDocument.create();
    const stampsByPage = groupBy(stamps, (s) => s.pageIndex);

    for (let i = 0; i < pageCount; i++) {
      if (redactSet.has(i)) {
        const jpgBytes = await rasterizeWithRedactions(pdfJsDoc, i + 1, redactions[i]);
        const img = await out.embedJpg(jpgBytes);
        const pageW = img.width * PDF_POINTS_PER_INCH / REDACT_DPI;
        const pageH = img.height * PDF_POINTS_PER_INCH / REDACT_DPI;
        const page = out.addPage([pageW, pageH]);
        page.drawImage(img, { x: 0, y: 0, width: pageW, height: pageH });
        await drawStamps(out, page, stampsByPage.get(i) || [], degrees);
      } else {
        const [copied] = await out.copyPages(src, [i]);
        // Carry no page annotations (comments, reviewer names) into the output
        if (stripMetadata) stripPageAnnotations(copied, PDFLib);
        const page = out.addPage(copied);
        await drawStamps(out, page, stampsByPage.get(i) || [], degrees);
      }
    }
  } finally {
    if (pdfJsDoc) pdfJsDoc.destroy();
  }

  if (stripMetadata) {
    out.setTitle("");
    out.setAuthor("");
    out.setSubject("");
    out.setKeywords([]);
    out.setCreator("VaultPDF");
    out.setProducer("VaultPDF");
  }

  const outBytes = await out.save();
  return {
    blob: new Blob([outBytes], { type: "application/pdf" }),
    rasterizedPages: redactPages
  };
}

/**
 * Renders one page at 200 DPI, paints the redaction boxes solid black,
 * and returns JPEG bytes.
 */
async function rasterizeWithRedactions(pdfJsDoc, pageNumber, boxes) {
  const page = await pdfJsDoc.getPage(pageNumber);
  const scale = REDACT_DPI / PDF_POINTS_PER_INCH;
  // getViewport applies the page's /Rotate, so normalized coords match what the user sees.
  const viewport = page.getViewport({ scale });

  const width = Math.ceil(viewport.width);
  const height = Math.ceil(viewport.height);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  await page.render({ canvasContext: ctx, viewport }).promise;

  ctx.fillStyle = "#000000";
  for (const b of boxes) {
    const x = clamp01(b.x) * width - BOX_PAD_PX;
    const y = clamp01(b.y) * height - BOX_PAD_PX;
    const w = clamp01(b.w) * width + BOX_PAD_PX * 2;
    const h = clamp01(b.h) * height + BOX_PAD_PX * 2;
    ctx.fillRect(x, y, w, h);
  }

  page.cleanup();
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Places signatures or image stamps on a pdf-lib page.
 * Coordinates are normalized, top-left origin, so they are converted to PDF's bottom-left space.
 */
async function drawStamps(doc, page, stamps, degrees) {
  const rot = (((page.getRotation().angle % 360) + 360) % 360);
  const { width: pw, height: ph } = page.getSize();
  for (const s of stamps) {
    const img = s.type === "jpg" ? await doc.embedJpg(s.bytes) : await doc.embedPng(s.bytes);
    const sx = clamp01(s.x);
    const sy = clamp01(s.y);
    const sw = clamp01(s.w);
    const sh = clamp01(s.h);
    if (rot === 90) {
      page.drawImage(img, {
        x: (sy + sh) * pw,
        y: sx * ph,
        width: sw * ph,
        height: sh * pw,
        rotate: degrees(90)
      });
    } else if (rot === 180) {
      page.drawImage(img, {
        x: pw - sx * pw,
        y: (sy + sh) * ph,
        width: sw * pw,
        height: sh * ph,
        rotate: degrees(180)
      });
    } else if (rot === 270) {
      page.drawImage(img, {
        x: pw - (sy + sh) * pw,
        y: ph - sx * ph,
        width: sw * ph,
        height: sh * pw,
        rotate: degrees(270)
      });
    } else {
      const w = sw * pw;
      const h = sh * ph;
      page.drawImage(img, {
        x: sx * pw,
        y: ph - sy * ph - h,
        width: w,
        height: h
      });
    }
  }
}

/**
 * Converts a drawn signature canvas or a typed signature into PNG bytes.
 * Transparent background, so the stamp blends into the page.
 */
export async function signatureToPngBytes(canvas) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function groupBy(items, keyFn) {
  const m = new Map();
  for (const it of items) {
    const k = keyFn(it);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return m;
}
