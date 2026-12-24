// VaultPDF Studio — Visual PDF Comparison (Side-by-Side Diff) panel
import { renderPageDiff } from "../engine/pdfDiff.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { t as tr } from "../engine/i18n.js";

export function initComparePanel({ setStatus, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    inputA: $("input-compare-a"),
    inputB: $("input-compare-b"),
    infoA: $("info-compare-a"),
    infoB: $("info-compare-b"),
    btnRun: $("btn-compare-run"),
    viewer: $("compare-viewer"),
    prev: $("compare-prev"),
    next: $("compare-next"),
    label: $("compare-page-label"),
    canvasA: $("compare-canvas-a"),
    canvasB: $("compare-canvas-b"),
    canvasDiff: $("compare-canvas-diff")
  };
  if (!els.inputA) return;

  let fileA = null, fileB = null, docA = null, docB = null, pageNum = 1, maxPages = 1;

  els.inputA.addEventListener("change", () => {
    fileA = els.inputA.files?.[0] || null;
    els.infoA.textContent = fileA ? `${fileA.name} (${formatBytes(fileA.size)})` : "";
    els.btnRun.disabled = !(fileA && fileB);
  });
  els.inputB.addEventListener("change", () => {
    fileB = els.inputB.files?.[0] || null;
    els.infoB.textContent = fileB ? `${fileB.name} (${formatBytes(fileB.size)})` : "";
    els.btnRun.disabled = !(fileA && fileB);
  });

  async function showPage(n) {
    pageNum = n;
    setStatus("status-compare", tr("m_comparing_page_0_of_1b49c6", [n, maxPages]));
    const { diffPct } = await renderPageDiff(docA, docB, n, els.canvasA, els.canvasB, els.canvasDiff);
    els.label.textContent = tr("m_page_0_of_1_712ce4", [n, maxPages, diffPct]);
    els.prev.disabled = n <= 1;
    els.next.disabled = n >= maxPages;
    setStatus("status-compare", tr("m_page_0_1_visual_4f96b8", [n, diffPct]));
  }

  els.btnRun.addEventListener("click", async () => {
    if (!fileA || !fileB) return;
    try {
      els.btnRun.disabled = true;
      setStatus("status-compare", tr("m_loading_both_pdfs_locally_477577"));
      const lib = await loadPdfJs();
      if (docA) docA.destroy();
      if (docB) docB.destroy();
      docA = await lib.getDocument({ data: new Uint8Array(await fileA.arrayBuffer()) }).promise;
      docB = await lib.getDocument({ data: new Uint8Array(await fileB.arrayBuffer()) }).promise;
      maxPages = Math.max(docA.numPages, docB.numPages);
      els.viewer.hidden = false;
      await showPage(1);
    } catch (err) {
      setStatus("status-compare", err.message, true);
    } finally {
      els.btnRun.disabled = !(fileA && fileB);
    }
  });

  els.prev.addEventListener("click", () => pageNum > 1 && showPage(pageNum - 1));
  els.next.addEventListener("click", () => pageNum < maxPages && showPage(pageNum + 1));
}
