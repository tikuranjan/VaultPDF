// VaultPDF Studio — Organize Pages panel
//
// Thumbnails render lazily (IntersectionObserver) at 0.4x scale, per blueprint section 5.3,
// so large PDFs don't spike memory. Pages can be dragged to reorder, rotated, or deleted.
// Export goes through organizePdf(), which builds one new file in a single pass.

import { organizePdf } from "../engine/pdfOps.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { t as tr } from "../engine/i18n.js";

const THUMB_SCALE = 0.4;

export function initThumbnailGrid({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-organize"),
    input: $("input-organize"),
    info: $("info-organize"),
    grid: $("organize-grid"),
    count: $("organize-count"),
    reset: $("organize-reset"),
    exportBtn: $("btn-organize-export")
  };
  if (!els.drop) return;

  const state = {
    file: null,
    bytes: null,          // Uint8Array of the source PDF, kept for export and rendering
    doc: null,
    numPages: 0,
    // Working order: [{ index (0-based original page), rotate (0|90|180|270) }]
    pages: [],
    // Small bitmaps per original page, reused when the grid is rebuilt after a reorder
    thumbs: new Map()
  };
  let observer = null;
  let dragFrom = null;

  // --- file loading ---
  const isPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("dragover"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("dragover"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("dragover");
    const f = Array.from(e.dataTransfer?.files || []).find(isPdf);
    if (f) openPdf(f);
  });
  els.input.addEventListener("change", () => {
    const f = Array.from(els.input.files || []).find(isPdf);
    if (f) openPdf(f);
  });

  async function openPdf(file) {
    try {
      setStatus("status-organize", tr("m_reading_pages_locally_5c2874"));
      const lib = await loadPdfJs();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      state.file = file;
      state.bytes = bytes;
      state.doc = doc;
      state.numPages = doc.numPages;
      state.thumbs.clear();
      resetOrder();
      els.info.textContent = tr("m_selected_0_1_2_bfe10b", [file.name, formatBytes(file.size), doc.numPages]);
      els.reset.disabled = false;
      setStatus("status-organize", "");
    } catch (err) {
      const pwd = err?.name === "PasswordException";
      setStatus("status-organize", pwd ? tr("m_this_pdf_is_password_b1d494") : err.message, true);
    }
  }

  function resetOrder() {
    state.pages = Array.from({ length: state.numPages }, (_, i) => ({ index: i, rotate: 0 }));
    render();
  }
  els.reset.addEventListener("click", () => state.doc && resetOrder());

  // --- rendering ---
  function render() {
    if (observer) observer.disconnect();
    observer = new IntersectionObserver(onIntersect, { root: els.grid.parentElement, rootMargin: "200px" });
    els.grid.innerHTML = "";

    state.pages.forEach((entry, pos) => {
      const fig = document.createElement("figure");
      fig.className = "thumb";
      fig.draggable = true;
      fig.dataset.pos = String(pos);

      const well = document.createElement("div");
      well.className = "thumb-well";
      const canvas = document.createElement("canvas");
      canvas.className = "thumb-canvas";
      canvas.dataset.index = String(entry.index);
      canvas.style.transform = `rotate(${entry.rotate}deg)`;
      well.appendChild(canvas);

      const cap = document.createElement("figcaption");
      cap.textContent = tr("m_0_orig_1_9b71d5", [pos + 1, entry.index + 1]);

      const tools = document.createElement("div");
      tools.className = "thumb-tools";
      tools.append(
        button("←", tr("m_move_left_525df5"), () => move(pos, pos - 1)),
        button("→", tr("m_move_right_3a43e5"), () => move(pos, pos + 1)),
        button("⟳", "Rotate 90°", () => rotate(pos)),
        button("✕", tr("m_delete_page_260b69"), () => remove(pos))
      );

      fig.append(well, cap, tools);
      fig.addEventListener("dragstart", (e) => {
        dragFrom = pos;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(pos)); // Firefox needs data to start a drag
      });
      fig.addEventListener("dragover", (e) => { e.preventDefault(); fig.classList.add("drop-target"); });
      fig.addEventListener("dragleave", () => fig.classList.remove("drop-target"));
      fig.addEventListener("drop", (e) => {
        e.preventDefault();
        fig.classList.remove("drop-target");
        if (dragFrom !== null) move(dragFrom, pos);
        dragFrom = null;
      });

      els.grid.appendChild(fig);
      observer.observe(canvas);
    });

    if (els.grid.parentElement) els.grid.parentElement.hidden = state.pages.length === 0;
    els.count.textContent = tr("m_0_of_1_pages_85e825", [state.pages.length, state.numPages]);
    els.exportBtn.disabled = state.pages.length === 0;
  }

  function button(label, title, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "thumb-btn";
    b.textContent = label;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", onClick);
    return b;
  }

  // Lazy render: only pages near the viewport get drawn
  async function onIntersect(entries) {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const canvas = entry.target;
      observer.unobserve(canvas);
      const index = Number(canvas.dataset.index);
      try {
        await drawThumb(canvas, index);
      } catch {
        canvas.classList.add("thumb-error");
      }
    }
  }

  async function drawThumb(canvas, index) {
    const cached = state.thumbs.get(index);
    if (cached) {
      canvas.width = cached.width;
      canvas.height = cached.height;
      canvas.getContext("2d").drawImage(cached, 0, 0);
      return;
    }
    const page = await state.doc.getPage(index + 1);
    const vp = page.getViewport({ scale: THUMB_SCALE });
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
    page.cleanup();
    // Keep a bitmap copy so a reorder can redraw without re-parsing the page
    state.thumbs.set(index, await createImageBitmap(canvas));
  }

  // --- edits ---
  function move(from, to) {
    if (to < 0 || to >= state.pages.length || from === to) return;
    const [item] = state.pages.splice(from, 1);
    state.pages.splice(to, 0, item);
    render();
  }

  function rotate(pos) {
    state.pages[pos].rotate = (state.pages[pos].rotate + 90) % 360;
    render();
  }

  function remove(pos) {
    state.pages.splice(pos, 1);
    render();
  }

  // --- export ---
  els.exportBtn.addEventListener("click", async () => {
    try {
      setStatus("status-organize", tr("m_building_the_new_pdf_bccbc3"));
      els.exportBtn.disabled = true;
      const blob = await organizePdf(state.bytes, state.pages.map((p) => ({ index: p.index, rotate: p.rotate })));
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${base}-organized.pdf`);
      setStatus("status-organize", tr("m_done_0_page_s_b61ae2", [state.pages.length, formatBytes(blob.size)]));
    } catch (err) {
      setStatus("status-organize", err.message, true);
    } finally {
      els.exportBtn.disabled = state.pages.length === 0;
    }
  });
}
