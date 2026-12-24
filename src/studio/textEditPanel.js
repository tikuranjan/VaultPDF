// VaultPDF Studio — Edit Text & Whiteout panel controller
// Click anywhere in "Add Text" mode to place or edit text; drag in "Whiteout" mode to cover old text.

import { applyTextEdits } from "../engine/pdfTextEdit.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { t as tr } from "../engine/i18n.js";

const MIN_BOX = 0.005;
const STAGE_MAX_PX = 760;

export function initTextEditPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-edittext"),
    input: $("input-edittext"),
    info: $("info-edittext"),
    viewer: $("edittext-viewer"),
    stage: $("edittext-stage"),
    canvas: $("edittext-canvas"),
    overlay: $("edittext-overlay"),
    prev: $("edittext-prev"),
    next: $("edittext-next"),
    pageLabel: $("edittext-page-label"),
    modeText: $("mode-edit-text"),
    modeWhiteout: $("mode-edit-whiteout"),
    textInput: $("edittext-value"),
    fontSelect: $("edittext-font"),
    sizeInput: $("edittext-size"),
    colorInput: $("edittext-color"),
    bgCheck: $("edittext-bg"),
    deleteSel: $("edittext-delete"),
    clearPage: $("edittext-clear-page"),
    undo: $("edittext-undo"),
    summary: $("edittext-summary"),
    exportBtn: $("btn-edittext-export")
  };
  if (!els.drop) return;

  const state = {
    file: null,
    doc: null,
    pageNum: 1,
    numPages: 0,
    scale: 1,
    mode: "text",           // "text" | "whiteout"
    whiteouts: {},          // { pageIndex (0-based): [{x,y,w,h}] }
    texts: [],              // [{ pageIndex, x, y, text, fontSize, color, font, bg }]
    selected: null,         // { kind: "text"|"whiteout", idx: number }
    dragStart: null,
    dragEl: null,
    draggingText: null,     // { idx, offsetX, offsetY }
    history: []
  };

  const acceptPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("dragover"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("dragover"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("dragover");
    const f = Array.from(e.dataTransfer?.files || []).find(acceptPdf);
    if (f) openPdf(f);
  });
  els.input.addEventListener("change", () => {
    const f = Array.from(els.input.files || []).find(acceptPdf);
    els.input.value = ""; // let the same file be picked again later
    if (f) openPdf(f);
  });

  async function openPdf(file) {
    try {
      setStatus("status-edittext", tr("m_opening_pdf_locally_ed4ac1"));
      const lib = await loadPdfJs();
      const bytes = await file.arrayBuffer();
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      state.file = file;
      state.doc = doc;
      state.numPages = doc.numPages;
      state.pageNum = 1;
      state.whiteouts = {};
      state.texts = [];
      state.selected = null;
      state.history = [];
      els.info.textContent = tr("m_selected_0_1_2_bfe10b", [file.name, formatBytes(file.size), doc.numPages]);
      els.viewer.hidden = false;
      await renderPage(1);
      setStatus("status-edittext", tr("m_click_anywhere_on_the_313346"));
    } catch (err) {
      const pwd = err?.name === "PasswordException";
      setStatus("status-edittext", pwd ? tr("m_this_pdf_is_password_b1d494") : err.message, true);
    }
  }

  async function renderPage(n) {
    state.pageNum = n;
    state.selected = null;
    const page = await state.doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const cssW = Math.min(STAGE_MAX_PX, els.stage.clientWidth || STAGE_MAX_PX);
    const scale = cssW / base.width;
    state.scale = scale;
    const vp = page.getViewport({ scale });
    els.canvas.width = Math.round(vp.width);
    els.canvas.height = Math.round(vp.height);
    els.canvas.style.width = `${vp.width}px`;
    els.canvas.style.height = `${vp.height}px`;
    els.overlay.style.width = `${vp.width}px`;
    els.overlay.style.height = `${vp.height}px`;
    await page.render({ canvasContext: els.canvas.getContext("2d"), viewport: vp }).promise;
    page.cleanup();
    drawOverlay();
    els.pageLabel.textContent = tr("m_page_0_of_1_c10e74", [n, state.numPages]);
    els.prev.disabled = n <= 1;
    els.next.disabled = n >= state.numPages;
    updateSummary();
  }

  els.prev.addEventListener("click", () => state.pageNum > 1 && renderPage(state.pageNum - 1));
  els.next.addEventListener("click", () => state.pageNum < state.numPages && renderPage(state.pageNum + 1));

  function snapshot() {
    const wCopy = {};
    for (const k of Object.keys(state.whiteouts)) wCopy[k] = state.whiteouts[k].map((b) => ({ ...b }));
    const tCopy = state.texts.map((t) => ({ ...t }));
    state.history.push({ whiteouts: wCopy, texts: tCopy });
    if (state.history.length > 50) state.history.shift();
  }

  function undo() {
    const prev = state.history.pop();
    if (!prev) return;
    state.whiteouts = prev.whiteouts;
    state.texts = prev.texts;
    state.selected = null;
    drawOverlay();
    updateSummary();
  }

  function deleteSelected() {
    if (!state.selected) return;
    snapshot();
    if (state.selected.kind === "text") {
      state.texts.splice(state.selected.idx, 1);
    } else {
      const list = state.whiteouts[state.pageNum - 1] || [];
      list.splice(state.selected.idx, 1);
    }
    state.selected = null;
    drawOverlay();
    updateSummary();
  }

  els.undo.addEventListener("click", undo);
  els.deleteSel.addEventListener("click", deleteSelected);
  els.clearPage.addEventListener("click", () => {
    snapshot();
    state.selected = null;
    delete state.whiteouts[state.pageNum - 1];
    state.texts = state.texts.filter((t) => t.pageIndex !== state.pageNum - 1);
    drawOverlay();
    updateSummary();
  });

  document.addEventListener("keydown", (e) => {
    if (!document.getElementById("panel-edittext")?.classList.contains("active")) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelected(); }
  });

  function setMode(mode) {
    state.mode = mode;
    els.modeText.classList.toggle("active", mode === "text");
    els.modeWhiteout.classList.toggle("active", mode === "whiteout");
    els.overlay.dataset.mode = mode;
  }
  els.modeText.addEventListener("click", () => setMode("text"));
  els.modeWhiteout.addEventListener("click", () => setMode("whiteout"));
  setMode("text");

  // Live-update selected text item when controls change
  function syncSelectedFromControls() {
    if (!state.selected || state.selected.kind !== "text") return;
    const item = state.texts[state.selected.idx];
    if (!item) return;
    item.text = els.textInput.value;
    item.font = els.fontSelect.value;
    item.fontSize = Math.max(6, Math.min(144, Number(els.sizeInput.value) || 14));
    item.color = els.colorInput.value;
    item.bg = els.bgCheck.checked;
    drawOverlay();
    updateSummary();
  }
  [els.textInput, els.fontSelect, els.sizeInput, els.colorInput, els.bgCheck].forEach((el) => {
    el.addEventListener("input", syncSelectedFromControls);
    el.addEventListener("change", syncSelectedFromControls);
  });

  function loadControlsFromSelected(item) {
    els.textInput.value = item.text;
    els.fontSelect.value = item.font;
    els.sizeInput.value = String(item.fontSize);
    els.colorInput.value = item.color;
    els.bgCheck.checked = !!item.bg;
  }

  function cssFontFor(key) {
    if (key === "times") return "Times New Roman, Times, serif";
    if (key === "courier") return "Courier New, Courier, monospace";
    return "Helvetica, Arial, sans-serif";
  }

  function drawOverlay() {
    els.overlay.textContent = "";
    const pageIdx = state.pageNum - 1;

    (state.whiteouts[pageIdx] || []).forEach((b, i) => {
      const d = document.createElement("div");
      d.className = "box whiteout-box" + (state.selected?.kind === "whiteout" && state.selected.idx === i ? " selected" : "");
      d.style.left = `${b.x * 100}%`;
      d.style.top = `${b.y * 100}%`;
      d.style.width = `${b.w * 100}%`;
      d.style.height = `${b.h * 100}%`;
      els.overlay.appendChild(d);
    });

    state.texts.forEach((t, idx) => {
      if (t.pageIndex !== pageIdx) return;
      const d = document.createElement("div");
      d.className = "text-item" + (state.selected?.kind === "text" && state.selected.idx === idx ? " selected" : "");
      d.dataset.idx = String(idx);
      d.textContent = t.text || " ";
      d.style.left = `${t.x * 100}%`;
      d.style.top = `${t.y * 100}%`;
      d.style.fontSize = `${Math.max(8, t.fontSize * state.scale)}px`;
      d.style.color = t.color;
      d.style.fontFamily = cssFontFor(t.font);
      d.style.fontWeight = t.font === "helvetica-bold" ? "700" : "400";
      if (t.bg) d.style.background = "#ffffff";
      els.overlay.appendChild(d);
    });
  }

  const norm = (e) => {
    const r = els.overlay.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    };
  };

  function rectFrom(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x),
      h: Math.abs(b.y - a.y)
    };
  }

  function inside(pt, r) {
    return pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
  }

  els.overlay.addEventListener("pointerdown", (e) => {
    if (!state.doc) return;
    const textEl = e.target.closest?.(".text-item");
    if (textEl && state.mode === "text") {
      const idx = Number(textEl.dataset.idx);
      state.selected = { kind: "text", idx };
      loadControlsFromSelected(state.texts[idx]);
      const p = norm(e);
      state.draggingText = {
        idx,
        offsetX: p.x - state.texts[idx].x,
        offsetY: p.y - state.texts[idx].y,
        moved: false
      };
      els.overlay.setPointerCapture(e.pointerId);
      drawOverlay();
      return;
    }

    els.overlay.setPointerCapture(e.pointerId);
    state.dragStart = norm(e);
    if (state.mode === "whiteout") {
      state.dragEl = document.createElement("div");
      state.dragEl.className = "box whiteout-box draft";
      els.overlay.appendChild(state.dragEl);
    }
  });

  els.overlay.addEventListener("pointermove", (e) => {
    if (state.draggingText) {
      const p = norm(e);
      const item = state.texts[state.draggingText.idx];
      if (!state.draggingText.moved) {
        snapshot();
        state.draggingText.moved = true;
      }
      item.x = Math.min(0.98, Math.max(0, p.x - state.draggingText.offsetX));
      item.y = Math.min(0.98, Math.max(0, p.y - state.draggingText.offsetY));
      drawOverlay();
      return;
    }
    if (!state.dragStart || !state.dragEl) return;
    const r = rectFrom(state.dragStart, norm(e));
    state.dragEl.style.left = `${r.x * 100}%`;
    state.dragEl.style.top = `${r.y * 100}%`;
    state.dragEl.style.width = `${r.w * 100}%`;
    state.dragEl.style.height = `${r.h * 100}%`;
  });

  els.overlay.addEventListener("pointerup", (e) => {
    if (state.draggingText) {
      state.draggingText = null;
      return;
    }
    if (!state.dragStart) return;
    const start = state.dragStart;
    const end = norm(e);
    state.dragStart = null;
    if (state.dragEl) { state.dragEl.remove(); state.dragEl = null; }

    const pageIdx = state.pageNum - 1;
    if (state.mode === "whiteout") {
      const r = rectFrom(start, end);
      const list = state.whiteouts[pageIdx] || [];
      if (r.w < MIN_BOX || r.h < MIN_BOX) {
        const hit = list.map((b, i) => ({ b, i })).reverse().find(({ b }) => inside(start, b));
        state.selected = hit ? { kind: "whiteout", idx: hit.i } : null;
        drawOverlay();
        return;
      }
      snapshot();
      state.whiteouts[pageIdx] = [...list, r];
      state.selected = { kind: "whiteout", idx: state.whiteouts[pageIdx].length - 1 };
    } else {
      const text = els.textInput.value.trim() || tr("m_new_text_606bbf");
      if (!els.textInput.value.trim()) els.textInput.value = text;
      snapshot();
      const item = {
        pageIndex: pageIdx,
        x: start.x,
        y: start.y,
        text,
        font: els.fontSelect.value,
        fontSize: Math.max(6, Math.min(144, Number(els.sizeInput.value) || 14)),
        color: els.colorInput.value,
        bg: els.bgCheck.checked
      };
      state.texts.push(item);
      state.selected = { kind: "text", idx: state.texts.length - 1 };
      els.textInput.focus();
      els.textInput.select();
    }
    drawOverlay();
    updateSummary();
  });

  function updateSummary() {
    const wCount = Object.values(state.whiteouts).reduce((n, a) => n + a.length, 0);
    const tCount = state.texts.filter((t) => String(t.text || "").trim() !== "").length;
    els.summary.textContent = state.doc
      ? tr("m_0_text_item_s_618c2a", [tCount, wCount])
      : "";
    els.exportBtn.disabled = !state.doc || (wCount === 0 && tCount === 0);
  }

  els.exportBtn.addEventListener("click", async () => {
    try {
      setStatus("status-edittext", tr("m_saving_edited_pdf_locally_81ab6b"));
      els.exportBtn.disabled = true;
      const bytes = await state.file.arrayBuffer();
      const skipped = [];
      const blob = await applyTextEdits({
        pdfBytes: bytes,
        PDFLib: window.PDFLib,
        whiteouts: state.whiteouts,
        texts: state.texts,
        onSkip: (sk) => skipped.push(sk)
      });
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${base}-edited.pdf`);
      const note = skipped.length
        ? ` ${skipped.length} item(s) were not added: ${skipped.map((sk) => `page ${sk.page} ${sk.kind === "text" ? "text" : "whiteout"} (${sk.reason})`).join("; ")}.`
        : "";
      setStatus("status-edittext", tr("m_done_saved_edited_pdf_04c4c8", [formatBytes(blob.size), note]), skipped.length > 0);
    } catch (err) {
      setStatus("status-edittext", err.message, true);
    } finally {
      updateSummary();
    }
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.doc) renderPage(state.pageNum); }, 200);
  });
}
