// VaultPDF Studio — Exact Target-KB & Preset PDF Compressor panel
import { compressPdfPreset, compressPdfToTargetKB } from "../engine/pdfCompress.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { t as tr } from "../engine/i18n.js";

export function initPdfCompressPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-pdfcompress"),
    input: $("input-pdfcompress"),
    info: $("info-pdfcompress"),
    mode: $("pdfcompress-mode"),
    kbWrap: $("pdfcompress-kb-wrap"),
    kb: $("pdfcompress-kb"),
    btn: $("btn-pdfcompress"),
    cancel: $("btn-pdfcompress-cancel")
  };
  let controller = null;
  if (!els.drop) return;

  let file = null;
  const isPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));

  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("dragover"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("dragover"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("dragover");
    const f = Array.from(e.dataTransfer?.files || []).find(isPdf);
    if (f) selectFile(f);
  });
  els.input.addEventListener("change", () => {
    const f = Array.from(els.input.files || []).find(isPdf);
    if (f) selectFile(f);
  });

  function selectFile(f) {
    file = f;
    els.info.textContent = tr("m_selected_0_1_6242eb", [f.name, formatBytes(f.size)]);
    els.btn.disabled = false;
    setStatus("status-pdfcompress", "");
  }

  els.mode.addEventListener("change", () => {
    els.kbWrap.hidden = els.mode.value !== "exact";
  });

  els.cancel?.addEventListener("click", () => controller?.abort());

  els.btn.addEventListener("click", async () => {
    if (!file) return;
    controller = new AbortController();
    try {
      els.btn.disabled = true;
      if (els.cancel) els.cancel.hidden = false;
      const lib = await loadPdfJs();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mode = els.mode.value;
      const onProgress = (done, total, dpi) =>
        setStatus("status-pdfcompress", tr("m_compressing_page_0_1_4a9223", [done, total, dpi]));

      let res;
      if (mode === "exact") {
        const targetKB = Number(els.kb.value) || 200;
        setStatus("status-pdfcompress", tr("m_shrinking_pdf_under_0_543a11", [targetKB]));
        res = await compressPdfToTargetKB(bytes, lib, window.PDFLib, targetKB, { onProgress, signal: controller.signal });
      } else {
        const presets = { screen: { dpi: 100, quality: 0.65 }, ebook: { dpi: 150, quality: 0.75 }, print: { dpi: 220, quality: 0.85 } };
        const p = presets[mode] || presets.ebook;
        setStatus("status-pdfcompress", tr("m_compressing_pdf_0_dpi_425644", [p.dpi]));
        res = await compressPdfPreset(bytes, lib, window.PDFLib, { ...p, onProgress, signal: controller.signal });
      }

      const pct = Math.max(0, Math.round((1 - res.finalBytes / res.originalBytes) * 100));
      const baseName = file.name.replace(/\.pdf$/i, "");
      downloadBlob(res.blob, `${baseName}-compressed.pdf`);
      const summary = `${formatBytes(res.originalBytes)} → ${formatBytes(res.finalBytes)} (${pct}% smaller, ${res.dpi} DPI).`;
      if (res.targetMet) {
        setStatus("status-pdfcompress", tr("m_done_0_d90df1", [summary]));
      } else {
        setStatus("status-pdfcompress", tr("m_could_not_reach_target_36e6de", [summary]), true);
      }
    } catch (err) {
      if (err?.name === "AbortError") {
        setStatus("status-pdfcompress", tr("m_compression_cancelled_7a2d9e"));
      } else {
        setStatus("status-pdfcompress", err.message, true);
      }
    } finally {
      els.btn.disabled = !file;
      if (els.cancel) els.cancel.hidden = true;
      controller = null;
    }
  });
}
