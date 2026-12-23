// VaultPDF Studio — PDF Export & Privacy panel
// PDF → images (PNG/JPG, 72/150/300 DPI, optional page range, one ZIP) and metadata stripping.

import { pdfToImages, stripPdfMetadata } from "../engine/pdfExport.js";
import { parsePageRanges, assertNotEncrypted } from "../engine/pdfOps.js";
import { loadPdfJs } from "./pdfjsLoader.js";

export function initExportPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-export"),
    input: $("input-export"),
    info: $("info-export"),
    format: $("export-format"),
    dpi: $("export-dpi"),
    pages: $("export-pages"),
    imagesBtn: $("btn-export-images"),
    metaBtn: $("btn-strip-meta")
  };
  if (!els.drop) return;

  const state = { file: null, bytes: null, numPages: 0 };
  const isPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));

  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("dragover"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("dragover"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("dragover");
    const f = Array.from(e.dataTransfer?.files || []).find(isPdf);
    if (f) load(f);
  });
  els.input.addEventListener("change", () => {
    const f = Array.from(els.input.files || []).find(isPdf);
    els.input.value = ""; // let the same file be picked again later
    if (f) load(f);
  });

  async function load(file) {
    try {
      setStatus("status-export", "Reading PDF locally…");
      const bytes = new Uint8Array(await file.arrayBuffer());
      assertNotEncrypted(bytes, file.name);
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      state.file = file;
      state.bytes = bytes;
      state.numPages = doc.numPages;
      doc.destroy();
      els.info.textContent = `Selected: ${file.name} (${formatBytes(file.size)}, ${state.numPages} pages)`;
      els.imagesBtn.disabled = false;
      els.metaBtn.disabled = false;
      setStatus("status-export", "");
    } catch (err) {
      const pwd = err?.name === "PasswordException";
      setStatus("status-export", pwd ? "This PDF is password-protected. Unlock it first." : err.message, true);
    }
  }

  els.imagesBtn.addEventListener("click", async () => {
    try {
      const lib = await loadPdfJs();
      const raw = els.pages.value.trim();
      const pages = raw ? parsePageRanges(raw, state.numPages).map((i) => i) : null;
      if (raw && (!pages || pages.length === 0)) {
        throw new Error(`No valid pages in "${raw}" (document has ${state.numPages} pages).`);
      }
      const format = els.format.value;
      const dpi = Number(els.dpi.value);
      els.imagesBtn.disabled = true;
      setStatus("status-export", "Rendering pages locally…");
      const zip = await pdfToImages(state.bytes, lib, {
        format,
        dpi,
        pages,
        onProgress: (done, total) => setStatus("status-export", `Rendering page ${done} of ${total}…`)
      });
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(zip, `${base}-${format}-${dpi}dpi.zip`);
      setStatus("status-export", `Done! ZIP of ${pages ? pages.length : state.numPages} image(s), ${formatBytes(zip.size)}.`);
    } catch (err) {
      setStatus("status-export", err.message, true);
    } finally {
      els.imagesBtn.disabled = !state.file;
    }
  });

  els.metaBtn.addEventListener("click", async () => {
    try {
      setStatus("status-export", "Removing metadata locally…");
      const blob = await stripPdfMetadata(state.bytes);
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${base}-clean.pdf`);
      setStatus("status-export", `Done! Author, title, dates and XMP removed (${formatBytes(blob.size)}).`);
    } catch (err) {
      setStatus("status-export", err.message, true);
    }
  });
}
