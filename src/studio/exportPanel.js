// VaultPDF Studio — PDF Export & Privacy panel
// PDF → images (PNG/JPG, 72/150/300 DPI, optional page range, one ZIP) and metadata stripping.

import { pdfToImages, stripPdfMetadata } from "../engine/pdfExport.js";
import { parsePageRanges, assertNotEncrypted } from "../engine/pdfOps.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { t as tr } from "../engine/i18n.js";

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
    if (f) load(f);
  });

  async function load(file) {
    try {
      setStatus("status-export", tr("m_reading_pdf_locally_22ee46"));
      const bytes = new Uint8Array(await file.arrayBuffer());
      assertNotEncrypted(bytes, file.name);
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      state.file = file;
      state.bytes = bytes;
      state.numPages = doc.numPages;
      doc.destroy();
      els.info.textContent = tr("m_selected_0_1_2_bfe10b", [file.name, formatBytes(file.size), state.numPages]);
      els.imagesBtn.disabled = false;
      els.metaBtn.disabled = false;
      setStatus("status-export", "");
    } catch (err) {
      const pwd = err?.name === "PasswordException";
      setStatus("status-export", pwd ? tr("m_this_pdf_is_password_b1d494") : err.message, true);
    }
  }

  els.imagesBtn.addEventListener("click", async () => {
    try {
      const lib = await loadPdfJs();
      const raw = els.pages.value.trim();
      const pages = raw ? parsePageRanges(raw, state.numPages).map((i) => i) : null;
      if (raw && (!pages || pages.length === 0)) {
        throw new Error(tr("m_no_valid_pages_in_b648a0", [raw, state.numPages]));
      }
      const format = els.format.value;
      const dpi = Number(els.dpi.value);
      els.imagesBtn.disabled = true;
      setStatus("status-export", tr("m_rendering_pages_locally_6a970f"));
      const zip = await pdfToImages(state.bytes, lib, {
        format,
        dpi,
        pages,
        onProgress: (done, total) => setStatus("status-export", tr("m_rendering_page_0_of_d710a4", [done, total]))
      });
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(zip, `${base}-${format}-${dpi}dpi.zip`);
      setStatus("status-export", tr("m_done_zip_of_0_d0af73", [pages ? pages.length : state.numPages, formatBytes(zip.size)]));
    } catch (err) {
      setStatus("status-export", err.message, true);
    } finally {
      els.imagesBtn.disabled = !state.file;
    }
  });

  els.metaBtn.addEventListener("click", async () => {
    try {
      setStatus("status-export", tr("m_removing_metadata_locally_b9afa9"));
      const blob = await stripPdfMetadata(state.bytes);
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${base}-clean.pdf`);
      setStatus("status-export", tr("m_done_author_title_dates_9881a7", [formatBytes(blob.size)]));
    } catch (err) {
      setStatus("status-export", err.message, true);
    }
  });
}
