// VaultPDF Studio — Redact & Sign panel controller
//
// Loads pdf.js lazily so a missing lib/ file only breaks this tab, not the whole Studio.
// All coordinates are normalized 0..1 with a top-left origin, matching the engine.

import { redactAndSign, signatureToPngBytes } from "../engine/pdfRedactSign.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { scanPageForPII } from "../engine/piiScanner.js";
import { storageGet, storageSet } from "../engine/i18n.js";

const MIN_BOX = 0.005;          // ignore accidental clicks smaller than 0.5% of the page
const STAMP_WIDTH = 0.24;       // default signature width as a fraction of page width
const STAGE_MAX_PX = 760;

export function initRedactPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-redact"),
    input: $("input-redact"),
    info: $("info-redact"),
    viewer: $("redact-viewer"),
    stage: $("redact-stage"),
    canvas: $("redact-canvas"),
    overlay: $("redact-overlay"),
    prev: $("redact-prev"),
    next: $("redact-next"),
    pageLabel: $("redact-page-label"),
    modeRedact: $("mode-redact"),
    modeSign: $("mode-sign"),
    clearPage: $("redact-clear-page"),
    deleteSel: $("redact-delete"),
    undo: $("redact-undo"),
    autoPii: $("redact-auto-pii"),
    sigPad: $("sig-pad"),
    sigClear: $("sig-clear"),
    sigText: $("sig-text"),
    sigFile: $("sig-file"),
    sigUse: $("sig-use"),
    sigPreview: $("sig-preview"),
    exportBtn: $("btn-redact-export"),
    summary: $("redact-summary"),
    warn: $("redact-warn")
  };
  if (!els.drop) return; // panel not present in this build

  const state = {
    file: null,
    doc: null,
    pageNum: 1,
    numPages: 0,
    pageSize: { w: 1, h: 1 },   // canvas CSS px for the current page
    mode: "redact",
    redactions: {},             // { pageIndex: [{x,y,w,h}] }
    stamps: [],                 // [{pageIndex,x,y,w,h,bytes,type}]
    sig: null,                  // { bytes, type, aspect, previewUrl }
    dragStart: null,
    dragEl: null,
    selected: null,             // index into the current page's redaction list
    history: []                 // undo stack of { redactions, stamps }
  };

  // --- file loading ---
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
    if (f) openPdf(f);
  });

  async function openPdf(file) {
    try {
      setStatus("status-redact", "Opening PDF locally…");
      const lib = await loadPdfJs();
      const bytes = await file.arrayBuffer();
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      state.file = file;
      state.doc = doc;
      state.numPages = doc.numPages;
      state.pageNum = 1;
      state.redactions = {};
      state.stamps = [];
      state.history = [];
      state.selected = null;
      els.info.textContent = `Selected: ${file.name} (${formatBytes(file.size)}, ${doc.numPages} pages)`;
      els.viewer.hidden = false;
      await renderPage(1);
      setStatus("status-redact", "");
    } catch (err) {
      const pwd = err?.name === "PasswordException";
      setStatus("status-redact", pwd ? "This PDF is password-protected. Unlock it first, then redact." : err.message, true);
    }
  }

  // --- page rendering ---
  async function renderPage(n) {
    state.pageNum = n;
    state.selected = null;
    const page = await state.doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const cssW = Math.min(STAGE_MAX_PX, els.stage.clientWidth || STAGE_MAX_PX);
    const scale = cssW / base.width;
    const vp = page.getViewport({ scale });
    els.canvas.width = Math.round(vp.width);
    els.canvas.height = Math.round(vp.height);
    els.canvas.style.width = `${vp.width}px`;
    els.canvas.style.height = `${vp.height}px`;
    els.overlay.style.width = `${vp.width}px`;
    els.overlay.style.height = `${vp.height}px`;
    state.pageSize = { w: vp.width, h: vp.height };
    await page.render({ canvasContext: els.canvas.getContext("2d"), viewport: vp }).promise;
    page.cleanup();
    drawOverlay();
    els.pageLabel.textContent = `Page ${n} of ${state.numPages}`;
    els.prev.disabled = n <= 1;
    els.next.disabled = n >= state.numPages;
    updateSummary();
  }

  els.prev.addEventListener("click", () => state.pageNum > 1 && renderPage(state.pageNum - 1));
  els.next.addEventListener("click", () => state.pageNum < state.numPages && renderPage(state.pageNum + 1));

  // --- undo ---
  function snapshot() {
    const copy = {};
    for (const k of Object.keys(state.redactions)) copy[k] = state.redactions[k].map((b) => ({ ...b }));
    state.history.push({ redactions: copy, stamps: state.stamps.slice() });
    if (state.history.length > 50) state.history.shift();
  }

  function undo() {
    const prev = state.history.pop();
    if (!prev) return;
    state.redactions = prev.redactions;
    state.stamps = prev.stamps;
    state.selected = null;
    drawOverlay();
    updateSummary();
  }

  function deleteSelected() {
    const list = state.redactions[state.pageNum - 1] || [];
    if (state.selected === null || !list[state.selected]) return;
    snapshot();
    list.splice(state.selected, 1);
    state.selected = null;
    drawOverlay();
    updateSummary();
  }

  els.undo.addEventListener("click", undo);
  els.deleteSel.addEventListener("click", deleteSelected);
  document.addEventListener("keydown", (e) => {
    if (!document.getElementById("panel-redact")?.classList.contains("active")) return;
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if ((e.key === "Delete" || e.key === "Backspace") && state.mode === "redact") { e.preventDefault(); deleteSelected(); }
  });

  // --- overlay: redaction boxes and stamps for the current page ---
  function drawOverlay() {
    els.overlay.querySelectorAll(".box, .stamp").forEach((n) => n.remove());
    (state.redactions[state.pageNum - 1] || []).forEach((b, i) => {
      const el = box(b, "box redact-box" + (i === state.selected ? " selected" : ""));
      els.overlay.appendChild(el);
    });
    for (const s of state.stamps.filter((s) => s.pageIndex === state.pageNum - 1)) {
      const img = document.createElement("img");
      img.className = "stamp";
      img.src = s.previewUrl;
      place(img, s);
      els.overlay.appendChild(img);
    }
  }

  function box(r, cls) {
    const d = document.createElement("div");
    d.className = cls;
    place(d, r);
    return d;
  }

  function place(el, r) {
    el.style.left = `${r.x * 100}%`;
    el.style.top = `${r.y * 100}%`;
    el.style.width = `${r.w * 100}%`;
    el.style.height = `${r.h * 100}%`;
  }

  // --- mode toggle ---
  function setMode(mode) {
    state.mode = mode;
    els.modeRedact.classList.toggle("active", mode === "redact");
    els.modeSign.classList.toggle("active", mode === "sign");
    els.overlay.dataset.mode = mode;
    els.warn.hidden = mode !== "redact";
  }
  els.modeRedact.addEventListener("click", () => setMode("redact"));
  els.modeSign.addEventListener("click", () => setMode("sign"));
  setMode("redact");

  // --- pointer: draw a box (redact) or place a stamp (sign) ---
  const norm = (e) => {
    const r = els.overlay.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    };
  };

  els.overlay.addEventListener("pointerdown", (e) => {
    if (!state.doc) return;
    if (state.mode === "sign" && !state.sig) {
      setStatus("status-redact", "Create a signature first (see Signature below).", true);
      return;
    }
    els.overlay.setPointerCapture(e.pointerId);
    state.dragStart = norm(e);
    if (state.mode === "redact") {
      state.dragEl = document.createElement("div");
      state.dragEl.className = "box redact-box draft";
      els.overlay.appendChild(state.dragEl);
    }
  });

  els.overlay.addEventListener("pointermove", (e) => {
    if (!state.dragStart || !state.dragEl) return;
    const p = norm(e);
    place(state.dragEl, rectFrom(state.dragStart, p));
  });

  els.overlay.addEventListener("pointerup", (e) => {
    if (!state.dragStart) return;
    const start = state.dragStart;
    const end = norm(e);
    state.dragStart = null;
    if (state.dragEl) { state.dragEl.remove(); state.dragEl = null; }

    if (state.mode === "redact") {
      const r = rectFrom(start, end);
      const list = state.redactions[state.pageNum - 1] || [];
      if (r.w < MIN_BOX || r.h < MIN_BOX) {
        // A click, not a drag: select the box under the pointer (topmost first)
        const hit = list.map((b, i) => ({ b, i })).reverse().find(({ b }) => inside(start, b));
        state.selected = hit ? hit.i : null;
        drawOverlay();
        return;
      }
      snapshot();
      state.redactions[state.pageNum - 1] = [...list, r];
      state.selected = null;
    } else {
      snapshot();
      // Stamp: top-left at the click point, width is a fraction of the page, height keeps aspect
      const w = STAMP_WIDTH;
      const pageAspect = state.pageSize.w / state.pageSize.h;
      const h = w * pageAspect * state.sig.aspect; // keep the stamp's proportions in real pixels
      const x = Math.min(start.x, 1 - w);
      const y = Math.min(start.y, 1 - h);
      state.stamps.push({ pageIndex: state.pageNum - 1, x, y, w, h, bytes: state.sig.bytes, type: state.sig.type, previewUrl: state.sig.previewUrl });
    }
    drawOverlay();
    updateSummary();
  });

  function inside(pt, r) {
    return pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
  }

  function rectFrom(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x),
      h: Math.abs(b.y - a.y)
    };
  }

  els.clearPage.addEventListener("click", () => {
    snapshot();
    state.selected = null;
    delete state.redactions[state.pageNum - 1];
    state.stamps = state.stamps.filter((s) => s.pageIndex !== state.pageNum - 1);
    drawOverlay();
    updateSummary();
  });


  // 1-Click Smart PII Auto-Redactor
  els.autoPii?.addEventListener("click", async () => {
    if (!state.doc) return;
    try {
      setStatus("status-redact", "Scanning current page for Emails, Phones, PAN, Aadhaar, SSN & Cards…");
      const found = await scanPageForPII(state.doc, state.pageNum);
      if (!found.length) {
        setStatus("status-redact", "No standard PII patterns detected on this page.");
        return;
      }
      snapshot();
      const idx = state.pageNum - 1;
      state.redactions[idx] = [...(state.redactions[idx] || []), ...found];
      drawOverlay();
      updateSummary();
      setStatus("status-redact", `Auto-detected ${found.length} PII item(s) on Page ${state.pageNum}. Review boxes, then click Redact & Download.`);
    } catch (err) {
      setStatus("status-redact", err.message, true);
    }
  });

  // Restore saved signature from chrome.storage.local
  storageGet("vaultpdf_saved_sig", null).then((saved) => {
    if (!saved?.b64) return;
    try {
      const bin = atob(saved.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      setSignature({ bytes, type: saved.type || "png", aspect: saved.aspect || 0.36 });
    } catch {}
  });

  // --- signature: drawn, typed, or uploaded ---
  let drawing = false;
  const ctxPad = els.sigPad.getContext("2d");
  ctxPad.lineWidth = 2.5;
  ctxPad.lineCap = "round";
  ctxPad.strokeStyle = "#0f172a";
  els.sigPad.addEventListener("pointerdown", (e) => {
    drawing = true;
    const p = padPoint(e);
    ctxPad.beginPath();
    ctxPad.moveTo(p.x, p.y);
  });
  els.sigPad.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = padPoint(e);
    ctxPad.lineTo(p.x, p.y);
    ctxPad.stroke();
  });
  ["pointerup", "pointerleave"].forEach((ev) => els.sigPad.addEventListener(ev, () => { drawing = false; }));
  function padPoint(e) {
    const r = els.sigPad.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (els.sigPad.width / r.width),
      y: (e.clientY - r.top) * (els.sigPad.height / r.height)
    };
  }

  els.sigClear.addEventListener("click", () => {
    ctxPad.clearRect(0, 0, els.sigPad.width, els.sigPad.height);
  });

  els.sigUse.addEventListener("click", async () => {
    try {
      let bytes, type, aspect;
      const typed = els.sigText.value.trim();
      const hasDrawn = isPadInked();
      if (hasDrawn) {
        bytes = await signatureToPngBytes(els.sigPad);
        type = "png";
        aspect = els.sigPad.height / els.sigPad.width;
      } else if (typed) {
        const c = document.createElement("canvas");
        c.width = 900;
        c.height = 260;
        const cx = c.getContext("2d");
        cx.fillStyle = "#0f172a";
        cx.font = "120px 'Brush Script MT', 'Segoe Script', cursive";
        cx.textBaseline = "middle";
        cx.fillText(typed, 20, 130);
        bytes = await signatureToPngBytes(c);
        type = "png";
        aspect = c.height / c.width;
      } else if (els.sigFile.files?.[0]) {
        const f = els.sigFile.files[0];
        bytes = new Uint8Array(await f.arrayBuffer());
        type = f.type === "image/jpeg" ? "jpg" : "png";
        const bmp = await createImageBitmap(f);
        aspect = bmp.height / bmp.width;
        bmp.close();
      } else {
        setStatus("status-redact", "Draw, type, or upload a signature first.", true);
        return;
      }
      setSignature({ bytes, type, aspect });
      let b64 = "";
      for (let i = 0; i < bytes.length; i++) b64 += String.fromCharCode(bytes[i]);
      storageSet("vaultpdf_saved_sig", { b64: btoa(b64), type, aspect });
      setStatus("status-redact", "Signature ready. Switch to Sign mode and click the page to place it.");
    } catch (err) {
      setStatus("status-redact", err.message, true);
    }
  });

  function isPadInked() {
    const data = ctxPad.getImageData(0, 0, els.sigPad.width, els.sigPad.height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
    return false;
  }

  function setSignature(sig) {
    if (state.sig?.previewUrl && !state.stamps.some((s) => s.previewUrl === state.sig.previewUrl)) URL.revokeObjectURL(state.sig.previewUrl);
    const previewUrl = URL.createObjectURL(new Blob([sig.bytes], { type: sig.type === "jpg" ? "image/jpeg" : "image/png" }));
    state.sig = { ...sig, previewUrl };
    els.sigPreview.src = previewUrl;
    els.sigPreview.hidden = false;
    drawOverlay();
  }

  // --- summary + export ---
  function updateSummary() {
    const boxes = Object.values(state.redactions).reduce((n, a) => n + a.length, 0);
    const pages = Object.keys(state.redactions).filter((k) => state.redactions[k].length).length;
    const stamps = state.stamps.length;
    els.summary.textContent = state.doc
      ? `${boxes} redaction box(es) on ${pages} page(s) · ${stamps} signature(s)`
      : "";
    els.exportBtn.disabled = !state.doc || (boxes === 0 && stamps === 0);
  }

  els.exportBtn.addEventListener("click", async () => {
    try {
      setStatus("status-redact", "Permanently redacting locally… (pages with boxes are rasterized at 200 DPI)");
      els.exportBtn.disabled = true;
      const lib = await loadPdfJs();
      const bytes = await state.file.arrayBuffer();
      const { blob, rasterizedPages } = await redactAndSign({
        pdfBytes: bytes,
        pdfjsLib: lib,
        PDFLib: window.PDFLib,
        redactions: state.redactions,
        stamps: state.stamps
      });
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${base}-redacted.pdf`);
      setStatus(
        "status-redact",
        `Done! ${formatBytes(blob.size)}. ${rasterizedPages.length} page(s) flattened to images, text under the boxes removed.`
      );
    } catch (err) {
      setStatus("status-redact", err.message, true);
    } finally {
      updateSummary();
    }
  });

  // Re-render on resize so the page fits the stage
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.doc) renderPage(state.pageNum); }, 200);
  });
}
