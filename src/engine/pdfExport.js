// VaultPDF Export & Privacy Engine
// - pdfToImages: renders PDF pages to PNG or JPG at 72/150/300 DPI, optionally as one ZIP.
// - stripPdfMetadata: clears author/title/keywords/dates and the XMP metadata stream.
// Both run locally. ZIP packaging uses the bundled fflate (window.fflate).

import { assertNotEncrypted } from "./pdfOps.js";

const ALLOWED_DPI = [72, 150, 300];

/**
 * @param {Uint8Array} bytes      Source PDF.
 * @param {object}     pdfjsLib   PDF.js module.
 * @param {object} [opts]
 * @param {"png"|"jpg"} [opts.format="png"]
 * @param {number} [opts.dpi=150]
 * @param {number[]|null} [opts.pages=null] 0-based page indices; null means all pages.
 * @param {boolean} [opts.zip=true]         Return one ZIP Blob (true) or an array of {name, blob}.
 * @param {(done:number,total:number)=>void} [opts.onProgress]
 */
export async function pdfToImages(bytes, pdfjsLib, {
  format = "png",
  dpi = 150,
  pages = null,
  zip = true,
  onProgress = () => {}
} = {}) {
  if (!ALLOWED_DPI.includes(dpi)) throw new Error(`DPI must be one of ${ALLOWED_DPI.join(", ")}.`);
  if (format !== "png" && format !== "jpg") throw new Error("Format must be png or jpg.");
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);

  let doc;
  try {
    doc = await pdfjsLib.getDocument({ data: u8.slice(0) }).promise;
  } catch (err) {
    if (err?.name === "PasswordException") throw new Error("This PDF is password-protected. Unlock it first.");
    throw err;
  }

  const targets = pages ?? Array.from({ length: doc.numPages }, (_, i) => i);
  for (const i of targets) {
    if (!Number.isInteger(i) || i < 0 || i >= doc.numPages) {
      throw new Error(`Page ${i + 1} does not exist (document has ${doc.numPages} pages).`);
    }
  }

  const mime = format === "png" ? "image/png" : "image/jpeg";
  const width = String(doc.numPages).length;
  const files = [];
  const scale = dpi / 72;

  for (let n = 0; n < targets.length; n++) {
    const page = await doc.getPage(targets[n] + 1);
    const vp = page.getViewport({ scale });
    const canvas = new OffscreenCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext("2d");
    if (format === "jpg") {
      // JPEG has no alpha: fill white so transparent areas don't turn black
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    page.cleanup();
    const blob = await canvas.convertToBlob({ type: mime, quality: 0.92 });
    const name = `page-${String(targets[n] + 1).padStart(width, "0")}.${format}`;
    files.push({ name, blob });
    onProgress(n + 1, targets.length);
  }
  doc.destroy();

  if (!zip) return files;
  return await zipFiles(files);
}

/** Packages {name, blob} entries into one ZIP Blob with fflate (store-level compression, images are already compressed). */
export async function zipFiles(files) {
  const fflate = window.fflate;
  if (!fflate) throw new Error("fflate is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const entries = {};
  for (const f of files) entries[f.name] = [new Uint8Array(await f.blob.arrayBuffer()), { level: 0 }];
  const zipped = fflate.zipSync(entries);
  return new Blob([zipped], { type: "application/zip" });
}

/**
 * Removes identifying metadata from a PDF: Info dictionary fields (author, title, subject,
 * keywords, creator, producer, dates) and the catalog's XMP /Metadata stream.
 * Loaded with updateMetadata:false so pdf-lib doesn't stamp its own Producer/ModDate back in.
 */
export async function stripPdfMetadata(bytes) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error("pdf-lib is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);
  const doc = await PDFLib.PDFDocument.load(u8, { ignoreEncryption: true, updateMetadata: false });

  doc.setTitle("");
  doc.setAuthor("");
  doc.setSubject("");
  doc.setKeywords([]);
  doc.setCreator("");
  doc.setProducer("");
  const info = doc.getInfoDict();
  for (const key of ["CreationDate", "ModDate", "Trapped"]) {
    info.delete(PDFLib.PDFName.of(key));
  }
  doc.catalog.delete(PDFLib.PDFName.of("Metadata"));

  const out = await doc.save({ updateFieldAppearances: false });
  return new Blob([out], { type: "application/pdf" });
}
