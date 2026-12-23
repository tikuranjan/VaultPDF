// VaultPDF crop & flatten (pdf-lib, fully offline).
// Crop sets each page's CropBox inside its MediaBox, so margins are hidden without changing the
// page size stored in the file. Flatten turns fillable form fields into plain page content.
import { assertNotEncrypted } from "./pdfOps.js";

/**
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {object} margins  Percent of each page to hide from each side, 0 to 40.
 * @param {number} margins.top, margins.bottom, margins.left, margins.right
 */
export async function cropPdf(bytes, margins) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error("pdf-lib is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);
  const m = {};
  for (const side of ["top", "bottom", "left", "right"]) {
    const v = Number(margins?.[side] ?? 0);
    if (!Number.isFinite(v) || v < 0 || v > 40) throw new Error(`Crop ${side} must be between 0% and 40%.`);
    m[side] = v / 100;
  }
  if (m.top + m.bottom >= 0.9 || m.left + m.right >= 0.9) throw new Error("Crop leaves too little of the page.");

  const doc = await PDFLib.PDFDocument.load(u8, { ignoreEncryption: true, updateMetadata: false });
  for (const page of doc.getPages()) {
    const box = page.getMediaBox();
    const w = box.width * (1 - m.left - m.right);
    const h = box.height * (1 - m.top - m.bottom);
    const x = box.x + box.width * m.left;
    const y = box.y + box.height * m.bottom;
    page.setCropBox(x, y, w, h);
  }
  const out = await doc.save({ updateFieldAppearances: false });
  return new Blob([out], { type: "application/pdf" });
}

/**
 * Flattens fillable form fields into the page so they can't be edited any more.
 * Returns the new PDF and how many fields were flattened.
 */
export async function flattenForms(bytes) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error("pdf-lib is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);
  const doc = await PDFLib.PDFDocument.load(u8, { ignoreEncryption: true, updateMetadata: false });
  const form = doc.getForm();
  const count = form.getFields().length;
  if (count === 0) throw new Error("This PDF has no fillable form fields to flatten.");
  form.flatten();
  const out = await doc.save({ updateFieldAppearances: false });
  return { blob: new Blob([out], { type: "application/pdf" }), fields: count };
}
