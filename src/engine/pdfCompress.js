// VaultPDF Exact Target-KB & Preset PDF Compressor
// Re-renders pages via PDF.js and rebuilds a compact PDF via pdf-lib using
// adaptive DPI + 6-step binary search on JPEG quality. 100% offline.

import { assertNotEncrypted } from "./pdfOps.js";

const PDF_POINTS_PER_INCH = 72;

async function buildCompressedPdf(pdfJsDoc, PDFLib, dpi, quality, onProgress) {
  const { PDFDocument } = PDFLib;
  const out = await PDFDocument.create();
  const scale = dpi / PDF_POINTS_PER_INCH;
  const numPages = pdfJsDoc.numPages;

  for (let i = 1; i <= numPages; i++) {
    const page = await pdfJsDoc.getPage(i);
    const vp = page.getViewport({ scale });
    const w = Math.max(1, Math.ceil(vp.width));
    const h = Math.max(1, Math.ceil(vp.height));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    page.cleanup();

    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    const jpgBytes = new Uint8Array(await blob.arrayBuffer());
    const img = await out.embedJpg(jpgBytes);
    const pageW = w * PDF_POINTS_PER_INCH / dpi;
    const pageH = h * PDF_POINTS_PER_INCH / dpi;
    const p = out.addPage([pageW, pageH]);
    p.drawImage(img, { x: 0, y: 0, width: pageW, height: pageH });
    onProgress?.(i, numPages, dpi, quality);
  }

  out.setTitle("");
  out.setAuthor("");
  out.setCreator("VaultPDF");
  out.setProducer("VaultPDF");
  const outBytes = await out.save();
  return new Blob([outBytes], { type: "application/pdf" });
}

export async function compressPdfPreset(pdfBytes, pdfjsLib, PDFLib, { dpi = 150, quality = 0.72, onProgress } = {}) {
  const u8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  assertNotEncrypted(u8);
  const pdfJsDoc = await pdfjsLib.getDocument({ data: u8.slice(0) }).promise;
  try {
    const blob = await buildCompressedPdf(pdfJsDoc, PDFLib, dpi, quality, onProgress);
    return { blob, originalBytes: u8.byteLength, finalBytes: blob.size, dpi, quality, targetMet: true };
  } finally {
    pdfJsDoc.destroy();
  }
}

export async function compressPdfToTargetKB(pdfBytes, pdfjsLib, PDFLib, targetKB, { onProgress } = {}) {
  const targetBytes = Math.max(20, Number(targetKB) || 200) * 1024;
  const u8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  assertNotEncrypted(u8);

  const pdfJsDoc = await pdfjsLib.getDocument({ data: u8.slice(0) }).promise;
  const dpiSteps = [150, 110, 85, 65, 50];
  let smallest = null;

  try {
    for (const dpi of dpiSteps) {
      let low = 0.22;
      let high = 0.85;
      let bestAtDpi = null;

      for (let step = 0; step < 5; step++) {
        const mid = (low + high) / 2;
        const blob = await buildCompressedPdf(pdfJsDoc, PDFLib, dpi, mid, onProgress);
        if (!smallest || blob.size < smallest.blob.size) {
          smallest = { blob, dpi, quality: mid };
        }
        if (blob.size <= targetBytes) {
          bestAtDpi = { blob, dpi, quality: mid };
          low = mid;
        } else {
          high = mid;
        }
      }

      if (bestAtDpi) {
        return {
          blob: bestAtDpi.blob,
          originalBytes: u8.byteLength,
          finalBytes: bestAtDpi.blob.size,
          dpi: bestAtDpi.dpi,
          quality: bestAtDpi.quality,
          targetMet: true
        };
      }
    }

    return {
      blob: smallest.blob,
      originalBytes: u8.byteLength,
      finalBytes: smallest.blob.size,
      dpi: smallest.dpi,
      quality: smallest.quality,
      targetMet: false
    };
  } finally {
    pdfJsDoc.destroy();
  }
}
