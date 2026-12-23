// VaultPDF Local PDF Engine
// - Images -> PDF works 100% natively with zero external libraries.
// - Merge / Split / Strip PDF Metadata uses bundled lib/pdf-lib.min.js when present.

import { convertAndStripExif } from "./imageOps.js";

/**
 * pdf-lib cannot decrypt. With ignoreEncryption it would copy pages whose streams are
 * still encrypted, which yields a corrupt file. So refuse encrypted PDFs with a clear message.
 */
export function assertNotEncrypted(bytes, name = "This file") {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 8 * 1024 * 1024)));
  const tail = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 64 * 1024)));
  if (/\/Encrypt\b/.test(head) || /\/Encrypt\b/.test(tail)) {
    throw new Error(`${name} is password-protected or encrypted. Unlock it first, then merge or split.`);
  }
}

/** Async, cheap check for a File/Blob: reads only the head and tail, never the whole file. */
export async function isEncryptedFile(file) {
  const head = new TextDecoder("latin1").decode(new Uint8Array(await file.slice(0, 8 * 1024 * 1024).arrayBuffer()));
  const tailStart = Math.max(0, file.size - 64 * 1024);
  const tail = new TextDecoder("latin1").decode(new Uint8Array(await file.slice(tailStart).arrayBuffer()));
  return /\/Encrypt\b/.test(head) || /\/Encrypt\b/.test(tail);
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
  const parts = String(rangeStr || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes("-")) {
      const [aStr, bStr] = part.split("-").map((s) => s.trim());
      let a = Math.max(1, parseInt(aStr, 10) || 1);
      let b = Math.min(totalPages, parseInt(bStr, 10) || totalPages);
      if (a > b) [a, b] = [b, a]; // "4-2" means pages 2 to 4
      for (let p = a; p <= b; p++) {
        if (!seen.has(p - 1)) { seen.add(p - 1); out.push(p - 1); }
      }
    } else {
      const p = parseInt(part, 10);
      if (p >= 1 && p <= totalPages && !seen.has(p - 1)) {
        seen.add(p - 1);
        out.push(p - 1);
      }
    }
  }
  return out;
}

export async function mergePdfs(files, { stripMetadata = true } = {}) {
  if (!hasPdfLib()) {
    throw new Error("pdf-lib.min.js is not installed in lib/. Run ./setup-libs.sh and reload the extension.");
  }
  if (!files || files.length === 0) throw new Error("Add at least one PDF to merge.");
  const { PDFDocument } = window.PDFLib;
  const merged = await PDFDocument.create();
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    assertNotEncrypted(bytes, f.name || "A file");
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const copied = await merged.copyPages(src, src.getPageIndices());
    copied.forEach((p) => merged.addPage(p));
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
    throw new Error("pdf-lib.min.js is not installed in lib/. Run ./setup-libs.sh and reload the extension.");
  }
  const { PDFDocument } = window.PDFLib;
  const bytes = new Uint8Array(await file.arrayBuffer());
  assertNotEncrypted(bytes, file.name || "This file");
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const indices = parsePageRanges(rangeStr, total);
  if (!indices.length) {
    throw new Error(`No valid pages found in "${rangeStr}" (document has ${total} pages).`);
  }
  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(src, indices);
  copied.forEach((p) => outDoc.addPage(p));
  if (stripMetadata) {
    outDoc.setTitle("");
    outDoc.setAuthor("");
    outDoc.setCreator("VaultPDF");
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
    throw new Error("pdf-lib.min.js is not installed in lib/. Reload the extension.");
  }
  const { PDFDocument, degrees } = window.PDFLib;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);
  const src = await PDFDocument.load(u8, { ignoreEncryption: true });
  const total = src.getPageCount();
  if (!pages.length) throw new Error("Keep at least one page.");
  for (const p of pages) {
    if (p.blank) {
      // A blank page takes its size from a reference page (default: the first page)
      const ref = p.sizeFrom ?? 0;
      if (!Number.isInteger(ref) || ref < 0 || ref >= total) throw new Error("Blank page has no valid reference page.");
      continue;
    }
    if (!Number.isInteger(p.index) || p.index < 0 || p.index >= total) {
      throw new Error(`Page ${p.index + 1} does not exist (document has ${total} pages).`);
    }
  }

  const out = await PDFDocument.create();
  // Copy each source page once, then reuse it for repeated entries
  const cache = new Map();
  for (const entry of pages) {
    const { rotate = 0 } = entry;
    let page;
    if (entry.blank) {
      const { width, height } = src.getPage(entry.sizeFrom ?? 0).getSize();
      page = out.addPage([width, height]);
    } else {
      const index = entry.index;
      let copied = cache.get(index);
      if (!copied) {
        [copied] = await out.copyPages(src, [index]);
        cache.set(index, copied);
      }
      page = out.addPage(copied);
    }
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

/**
 * Splits a PDF into one PDF per page and packs them into a single ZIP (page-001.pdf, ...).
 * Each page keeps its own size and rotation.
 */
export async function splitEachPage(file, { stripMetadata = true } = {}) {
  if (!hasPdfLib()) throw new Error("pdf-lib is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const fflate = window.fflate;
  if (!fflate) throw new Error("fflate is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const { PDFDocument } = window.PDFLib;
  const bytes = new Uint8Array(await file.arrayBuffer());
  assertNotEncrypted(bytes, file.name || "This file");
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const total = src.getPageCount();
  const width = String(total).length;
  const entries = {};
  for (let i = 0; i < total; i++) {
    const one = await PDFDocument.create();
    const [copied] = await one.copyPages(src, [i]);
    one.addPage(copied);
    if (stripMetadata) {
      one.setTitle(""); one.setAuthor(""); one.setSubject(""); one.setKeywords([]);
      one.setCreator("VaultPDF"); one.setProducer("VaultPDF");
    }
    const out = await one.save();
    entries[`page-${String(i + 1).padStart(width, "0")}.pdf`] = [out, { level: 6 }];
  }
  return new Blob([fflate.zipSync(entries)], { type: "application/zip" });
}
