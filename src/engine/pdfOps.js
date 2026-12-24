// VaultPDF Local PDF Engine
// - Images -> PDF works 100% natively with zero external libraries.
// - Merge / Split / Strip PDF Metadata uses bundled lib/pdf-lib.min.js when present.

import { convertAndStripExif } from "./imageOps.js";
import { t as tr } from "./i18n.js";

/**
 * pdf-lib cannot decrypt. With ignoreEncryption it would copy pages whose streams are
 * still encrypted, which yields a corrupt file. So refuse encrypted PDFs with a clear message.
 */
export function assertNotEncrypted(bytes, name = "This file") {
  // Scan the whole file in overlapping chunks so an /Encrypt marker anywhere is found.
  const CHUNK = 4 * 1024 * 1024;
  const OVERLAP = 32;
  const dec = new TextDecoder("latin1");
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const from = Math.max(0, start - OVERLAP);
    const text = dec.decode(bytes.subarray(from, Math.min(bytes.length, start + CHUNK)));
    if (/\/Encrypt\b/.test(text)) {
      throw new Error(tr("m_0_is_password_protected_25c7a9", [name]));
    }
  }
}

/**
 * Removes page-level annotations (comments, sticky notes, form widgets with author names)
 * from a page copied into a new document, so copied pages don't carry reviewer identities.
 */
export function stripPageAnnotations(page, PDFLib) {
  page.node.delete(PDFLib.PDFName.of("Annots"));
  page.node.delete(PDFLib.PDFName.of("PieceInfo"));
  page.node.delete(PDFLib.PDFName.of("Metadata"));
}

export function hasPdfLib() {
  return typeof window !== "undefined" && !!window.PDFLib;
}

/**
 * Pure-JS PDF 1.4 generator for Images -> PDF (zero external dependencies).
 * Converts each image to a clean JPEG (stripping EXIF) and embeds it with /DCTDecode.
 */
export async function imagesToPdf(files, { pageSize = "fit", margin = 24, quality = 0.88 } = {}) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const pushStr = (s) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (u8) => {
    chunks.push(u8);
    offset += u8.length;
  };

  // Prepare JPEG bytes + dimensions for each image
  const pages = [];
  for (const f of files) {
    const { blob, width, height } = await convertAndStripExif(f, {
      format: "image/jpeg",
      quality,
      maxDim: 2400
    });
    const jpgBytes = new Uint8Array(await blob.arrayBuffer());
    pages.push({ jpgBytes, imgW: width, imgH: height });
  }

  const offsets = [0]; // 1-indexed PDF objects
  const startObj = (id) => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };

  pushStr("%PDF-1.4\n");
  pushBytes(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

  // Object 1: Catalog, Object 2: Pages
  // Each page uses 3 objects: Page (pId), Content (cId), Image XObject (iId)
  const pageIds = [];
  let nextId = 3;
  for (let i = 0; i < pages.length; i++) {
    pageIds.push({ pId: nextId, cId: nextId + 1, iId: nextId + 2 });
    nextId += 3;
  }

  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map((x) => `${x.pId} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`);

  for (let i = 0; i < pages.length; i++) {
    const { jpgBytes, imgW, imgH } = pages[i];
    const { pId, cId, iId } = pageIds[i];

    let pw = imgW;
    let ph = imgH;
    let drawW = imgW;
    let drawH = imgH;
    let dx = 0;
    let dy = 0;

    if (pageSize === "a4") {
      pw = 595.28;
      ph = 841.89;
      const availW = pw - margin * 2;
      const availH = ph - margin * 2;
      const sc = Math.min(availW / imgW, availH / imgH);
      drawW = imgW * sc;
      drawH = imgH * sc;
      dx = (pw - drawW) / 2;
      dy = (ph - drawH) / 2;
    }

    const contentStr = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    const contentBytes = enc.encode(contentStr);

    startObj(pId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 ${iId} 0 R >> >> /Contents ${cId} 0 R >>\nendobj\n`
    );

    startObj(cId);
    pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr("\nendstream\nendobj\n");

    startObj(iId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgBytes.length} >>\nstream\n`
    );
    pushBytes(jpgBytes);
    pushStr("\nendstream\nendobj\n");
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${nextId}\n0000000000 65535 f \n`);
  for (let id = 1; id < nextId; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${nextId} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return new Blob(chunks, { type: "application/pdf" });
}

/**
 * Parse page range string like "1-3, 5, 8-10" into 0-based unique indices.
 */
export function parsePageRanges(rangeStr, totalPages) {
  const out = [];
  const seen = new Set();
  const add = (p) => {
    if (p >= 1 && p <= totalPages && !seen.has(p - 1)) {
      seen.add(p - 1);
      out.push(p - 1);
    }
  };
  const parts = String(rangeStr || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes("-")) {
      const [aStr, bStr] = part.split("-").map((s) => s.trim());
      const a = aStr === "" ? 1 : parseInt(aStr, 10);
      const b = bStr === "" ? totalPages : parseInt(bStr, 10);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a) continue; // malformed or reversed
      for (let p = a; p <= Math.min(b, totalPages); p++) add(p);
    } else {
      add(parseInt(part, 10));
    }
  }
  return out;
}

function PDFLib_() { return window.PDFLib; }

export async function mergePdfs(files, { stripMetadata = true } = {}) {
  if (!hasPdfLib()) {
    throw new Error(tr("m_pdf_lib_min_js_377242"));
  }
  const { PDFDocument } = window.PDFLib;
  const merged = await PDFDocument.create();
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    assertNotEncrypted(bytes, f.name || "A file");
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const copied = await merged.copyPages(src, src.getPageIndices());
    copied.forEach((p) => {
      if (stripMetadata) stripPageAnnotations(p, PDFLib_());
      merged.addPage(p);
    });
  }
  if (stripMetadata) {
    merged.setTitle("");
    merged.setAuthor("");
    merged.setSubject("");
    merged.setCreator("VaultPDF");
    merged.setProducer("VaultPDF");
  }
  const outBytes = await merged.save();
  return new Blob([outBytes], { type: "application/pdf" });
}

export async function splitPdf(file, rangeStr, { stripMetadata = true } = {}) {
  if (!hasPdfLib()) {
    throw new Error(tr("m_pdf_lib_min_js_377242"));
  }
  const { PDFDocument } = window.PDFLib;
  const bytes = new Uint8Array(await file.arrayBuffer());
  assertNotEncrypted(bytes, file.name || "This file");
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const indices = parsePageRanges(rangeStr, total);
  if (!indices.length) {
    throw new Error(tr("m_no_valid_pages_found_9e2a9a", [rangeStr, total]));
  }
  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(src, indices);
  copied.forEach((p) => {
    if (stripMetadata) stripPageAnnotations(p, window.PDFLib);
    outDoc.addPage(p);
  });
  if (stripMetadata) {
    outDoc.setTitle("");
    outDoc.setAuthor("");
    outDoc.setSubject("");
    outDoc.setKeywords([]);
    outDoc.setCreator("VaultPDF");
    outDoc.setProducer("VaultPDF");
  }
  const outBytes = await outDoc.save();
  return { blob: new Blob([outBytes], { type: "application/pdf" }), pageCount: indices.length, totalPages: total };
}

/**
 * Builds a new PDF from an ordered list of source pages, each with an optional extra rotation.
 * Pages can be reordered, repeated, dropped (by omission), or rotated, all in one pass.
 * @param {Uint8Array|ArrayBuffer} bytes Source PDF.
 * @param {Array<{index:number, rotate?:number}>} pages 0-based source indices in output order.
 *        rotate is added to the page's existing rotation, in multiples of 90.
 */
export async function organizePdf(bytes, pages, { stripMetadata = true } = {}) {
  if (!hasPdfLib()) {
    throw new Error(tr("m_pdf_lib_min_js_4a219d"));
  }
  const { PDFDocument, degrees } = window.PDFLib;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);
  const src = await PDFDocument.load(u8, { ignoreEncryption: true });
  const total = src.getPageCount();
  if (!pages.length) throw new Error(tr("m_keep_at_least_one_bc2ac9"));
  for (const p of pages) {
    if (!Number.isInteger(p.index) || p.index < 0 || p.index >= total) {
      throw new Error(tr("m_page_0_does_not_de8118", [p.index + 1, total]));
    }
  }

  const out = await PDFDocument.create();
  // Copy each entry independently so repeated pages can have distinct rotations
  for (const { index, rotate = 0 } of pages) {
    const [copied] = await out.copyPages(src, [index]);
    if (stripMetadata) stripPageAnnotations(copied, window.PDFLib);
    const page = out.addPage(copied);
    const base = page.getRotation().angle;
    const next = ((((base + rotate) % 360) + 360) % 360);
    page.setRotation(degrees(next));
  }
  if (stripMetadata) {
    out.setTitle("");
    out.setAuthor("");
    out.setSubject("");
    out.setCreator("VaultPDF");
    out.setProducer("VaultPDF");
  }
  const outBytes = await out.save();
  return new Blob([outBytes], { type: "application/pdf" });
}
