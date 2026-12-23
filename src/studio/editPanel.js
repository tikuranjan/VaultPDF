// VaultPDF Studio — Edit PDF panel
// Adds text, highlights, boxes, pen strokes, images, and white-out covers on top of pages.
// Edits are stored in normalized page coordinates and applied in one pass on export.

import { applyEdits } from "../engine/pdfEdit.js";
import { assertNotEncrypted } from "../engine/pdfOps.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { fontsFor } from "./scriptFonts.js";

const STAGE_MAX_PX = 760;
const MIN_DRAG = 0.005;

export function initEditPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-edit"), input: $("input-edit"), info: $("info-edit"),
    viewer: $("edit-viewer"), stage: $("edit-stage"), canvas: $("edit-canvas"), overlay: $("edit-overlay"),
    prev: $("edit-prev"), next: $("edit-next"), pageLabel: $("edit-page-label"),
    tools: document.querySelectorAll("[data-edit-tool]"),
    text: $("edit-text"), size: $("edit-size"), color: $("edit-color"),
    imgFile: $("edit-image"), undo: $("edit-undo"), clearPage: $("edit-clear-page"),
    list: $("edit-summary"), warn: $("edit-warn"), exportBtn: $("btn-edit-export"), hint: $("edit-hint")
  };
  if (!els.drop) return;

  const state = {
    file: null, bytes: null, doc: null, numPages: 0, pageNum: 1,
    scale: 1, cssW: 1, cssH: 1, pageBaseW: 1, pageBaseH: 1, rotated: false,
    tool: "text", edits: [], history: [], drag: null, penPts: null, imageInfo: null
  };

  const isPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("dragover"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("dragover"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault(); els.drop.classList.remove("dragover");
    const f = Array.from(e.dataTransfer?.files || []).find(isPdf);
    if (f) load(f);
  });
  els.input.addEventListener("change", () => {
    const f = Array.from(els.input.files || []).find(isPdf);
    els.input.value = "";
    if (f) load(f);
  });

  async function load(file) {
    try {
      setStatus("status-edit", "Opening PDF locally…");
      const bytes = new Uint8Array(await file.arrayBuffer());
      assertNotEncrypted(bytes, file.name);
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      Object.assign(state, { file, bytes, doc, numPages: doc.numPages, edits: [], history: [] });
      els.info.textContent = `Selected: ${file.name} (${formatBytes(file.size)}, ${doc.numPages} pages)`;
      els.viewer.hidden = false;
      await renderPage(1);
      setStatus("status-edit", "");
    } catch (err) {
      setStatus("status-edit", err.name === "PasswordException" ? "This PDF is password-protected. Unlock it first." : err.message, true);
    }
  }

  async function renderPage(n) {
    state.pageNum = n;
    const page = await state.doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    state.pageBaseW = base.width; state.pageBaseH = base.height;
    state.rotated = (page.rotate || 0) !== 0;
    const cssW = Math.min(STAGE_MAX_PX, els.stage.clientWidth || STAGE_MAX_PX);
    state.scale = cssW / base.width;
    const vp = page.getViewport({ scale: state.scale });
    state.cssW = vp.width; state.cssH = vp.height;
    els.canvas.width = Math.round(vp.width); els.canvas.height = Math.round(vp.height);
    els.canvas.style.width = `${vp.width}px`; els.canvas.style.height = `${vp.height}px`;
    els.overlay.style.width = `${vp.width}px`; els.overlay.style.height = `${vp.height}px`;
    await page.render({ canvasContext: els.canvas.getContext("2d"), viewport: vp }).promise;
    page.cleanup();
    els.pageLabel.textContent = `Page ${n} of ${state.numPages}`;
    els.prev.disabled = n <= 1; els.next.disabled = n >= state.numPages;
    drawOverlay();
    refresh();
  }
  els.prev.addEventListener("click", () => state.pageNum > 1 && renderPage(state.pageNum - 1));
  els.next.addEventListener("click", () => state.pageNum < state.numPages && renderPage(state.pageNum + 1));

  // ---- tools
  els.tools.forEach((b) => b.addEventListener("click", () => {
    state.tool = b.dataset.editTool;
    els.tools.forEach((x) => x.classList.toggle("active", x === b));
    els.overlay.dataset.tool = state.tool;
    els.warn.hidden = state.tool !== "whiteout";
    refresh();
  }));
  els.tools[0]?.classList.add("active");
  els.overlay.dataset.tool = state.tool;

  els.imgFile.addEventListener("change", async () => {
    const f = els.imgFile.files?.[0];
    if (!f) { state.imageInfo = null; refresh(); return; }
    const bmp = await createImageBitmap(f);
    state.imageInfo = { bytes: new Uint8Array(await f.arrayBuffer()), kind: f.type === "image/jpeg" ? "jpg" : "png", aspect: bmp.height / bmp.width };
    bmp.close();
    refresh();
  });

  // ---- overlay: pointer placement and drawing
  const norm = (e) => {
    const r = els.overlay.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  };

  els.overlay.addEventListener("pointerdown", (e) => {
    if (!state.doc || state.rotated) return;
    els.overlay.setPointerCapture(e.pointerId);
    const p = norm(e);
    state.drag = { start: p, last: p, moved: false };
    if (state.tool === "pen") state.penPts = [[p.x, p.y]];
    if (["highlight", "box", "whiteout"].includes(state.tool)) {
      const d = document.createElement("div");
      d.className = "edit-draft";
      els.overlay.appendChild(d);
      state.drag.el = d;
    }
  });

  els.overlay.addEventListener("pointermove", (e) => {
    if (!state.drag) return;
    const p = norm(e);
    state.drag.last = p;
    if (Math.hypot(p.x - state.drag.start.x, p.y - state.drag.start.y) > MIN_DRAG) state.drag.moved = true;
    if (state.tool === "pen") state.penPts.push([p.x, p.y]);
    if (state.drag.el) place(state.drag.el, rectFrom(state.drag.start, p));
  });

  els.overlay.addEventListener("pointerup", async (e) => {
    if (!state.drag) return;
    const { start, moved, el } = state.drag;
    const p = norm(e);
    state.drag = null;
    if (el) el.remove();
    const page = state.pageNum - 1;
    const color = hexToRgb(els.color.value);
    if (state.tool === "text") {
      const text = els.text.value.trim();
      if (!text) return setStatus("status-edit", "Type the text first, then click the page to place it.", true);
      add({ page, type: "text", x: start.x, y: start.y, text, size: Number(els.size.value) || 14, color });
    } else if (state.tool === "image") {
      if (!state.imageInfo) return setStatus("status-edit", "Choose an image first.", true);
      const w = 0.25, h = Math.min(0.5, w * state.imageInfo.aspect * (state.pageBaseW / state.pageBaseH));
      add({ page, type: "image", x: Math.min(start.x, 1 - w), y: Math.min(start.y, 1 - h), w, h, bytes: state.imageInfo.bytes, kind: state.imageInfo.kind });
    } else if (state.tool === "pen") {
      if (state.penPts && state.penPts.length > 1) add({ page, type: "pen", points: state.penPts, color, width: 2 });
      state.penPts = null;
    } else if (["highlight", "box", "whiteout"].includes(state.tool) && moved) {
      const r = rectFrom(start, p);
      if (r.w >= MIN_DRAG && r.h >= MIN_DRAG) add({ page, type: state.tool, ...r, color });
    }
    setStatus("status-edit", "");
  });

  function add(edit) {
    state.history.push(state.edits.slice());
    state.edits.push(edit);
    drawOverlay();
    refresh();
  }
  function undo() {
    if (!state.history.length) return;
    state.edits = state.history.pop();
    drawOverlay(); refresh();
  }
  els.undo.addEventListener("click", undo);
  document.addEventListener("keydown", (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  });
  els.clearPage.addEventListener("click", () => {
    state.history.push(state.edits.slice());
    state.edits = state.edits.filter((x) => x.page !== state.pageNum - 1);
    drawOverlay(); refresh();
  });

  // ---- preview of edits on the current page
  function drawOverlay() {
    els.overlay.querySelectorAll(".edit-item").forEach((n) => n.remove());
    const pageIdx = state.pageNum - 1;
    for (const e of state.edits) {
      if (e.page !== pageIdx) continue;
      const item = document.createElement("div");
      item.className = `edit-item edit-${e.type}`;
      if (e.type === "text") {
        item.textContent = e.text;
        item.style.left = `${e.x * 100}%`; item.style.top = `${e.y * 100}%`;
        item.style.fontSize = `${e.size * state.scale}px`;
        item.style.color = rgbCss(e.color);
      } else if (e.type === "pen") {
        const pts = e.points.map(([x, y]) => `${x * state.cssW},${y * state.cssH}`).join(" ");
        item.innerHTML = `<svg width="${state.cssW}" height="${state.cssH}" style="position:absolute;left:0;top:0;overflow:visible"><polyline points="${pts}" fill="none" stroke="${rgbCss(e.color)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        item.style.left = "0"; item.style.top = "0";
      } else if (e.type === "image") {
        const img = document.createElement("img");
        img.src = URL.createObjectURL(new Blob([e.bytes], { type: e.kind === "jpg" ? "image/jpeg" : "image/png" }));
        img.onload = () => URL.revokeObjectURL(img.src); // object URL is only needed to paint the preview
        img.style.width = "100%"; img.style.height = "100%";
        item.appendChild(img);
        place(item, e);
      } else {
        place(item, e);
        if (e.type === "highlight") item.style.background = "rgba(250,220,40,0.35)";
        if (e.type === "box") item.style.border = `2px solid ${rgbCss(e.color)}`;
        if (e.type === "whiteout") item.style.background = "#fff";
      }
      els.overlay.appendChild(item);
    }
  }

  function place(el, r) {
    el.style.left = `${r.x * 100}%`; el.style.top = `${r.y * 100}%`;
    el.style.width = `${r.w * 100}%`; el.style.height = `${r.h * 100}%`;
  }

  function refresh() {
    const here = state.edits.filter((e) => e.page === state.pageNum - 1).length;
    const total = state.edits.length;
    els.list.textContent = state.file ? `${total} edit(s) in total · ${here} on this page` : "";
    els.exportBtn.disabled = total === 0;
    els.undo.disabled = state.history.length === 0;
    els.clearPage.disabled = here === 0;
    let reason = "";
    if (state.rotated) reason = `Page ${state.pageNum} is rotated, so it can't be edited yet. Use another page.`;
    else if (state.tool === "text" && !els.text.value.trim()) reason = "Type text in the box above, then click the page.";
    else if (state.tool === "image" && !state.imageInfo) reason = "Choose an image file above, then click the page.";
    else if (state.tool === "pen") reason = "Drag on the page to draw.";
    else if (["highlight", "box", "whiteout"].includes(state.tool)) reason = "Drag over an area of the page.";
    els.hint.textContent = state.file ? reason : "";
  }
  els.text.addEventListener("input", refresh);
  els.size.addEventListener("input", refresh);

  // ---- export
  els.exportBtn.addEventListener("click", async () => {
    try {
      els.exportBtn.disabled = true;
      setStatus("status-edit", "Applying edits locally…");
      const sample = state.edits.filter((e) => e.type === "text").map((e) => e.text).join(" ");
      const { fonts } = await fontsFor(sample);
      const blob = await applyEdits(state.bytes, state.edits, { fonts: fonts || {} });
      downloadBlob(blob, `${state.file.name.replace(/\.pdf$/i, "")}-edited.pdf`);
      setStatus("status-edit", `Done! ${state.edits.length} edit(s) applied (${formatBytes(blob.size)}).`);
    } catch (err) {
      setStatus("status-edit", err.message, true);
    } finally { refresh(); }
  });
}

function clamp01(v) { return Math.min(1, Math.max(0, v)); }
function rectFrom(a, b) { return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; }
function hexToRgb(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function rgbCss(c) { return `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`; }
