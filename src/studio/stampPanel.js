// VaultPDF Studio — Page Numbers & Watermark panel
import { stampPdf } from "../engine/pdfStamp.js";
import { assertNotEncrypted } from "../engine/pdfOps.js";
import { loadPdfJs } from "./pdfjsLoader.js";
import { fontsFor } from "./scriptFonts.js";

export function initStampPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-stamp"), input: $("input-stamp"), info: $("info-stamp"),
    useNum: $("stamp-use-numbers"), pos: $("stamp-position"), fmt: $("stamp-format"), skip: $("stamp-skip-first"), numerals: $("stamp-numerals"),
    useWm: $("stamp-use-watermark"), wmText: $("stamp-wm-text"), angle: $("stamp-wm-angle"), opacity: $("stamp-wm-opacity"),
    btn: $("btn-stamp"), hint: $("stamp-hint")
  };
  if (!els.drop) return;

  const state = { file: null, bytes: null, pages: 0 };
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
    els.input.value = "";
    if (f) load(f);
  });

  async function load(file) {
    try {
      setStatus("status-stamp", "Reading PDF locally…");
      const bytes = new Uint8Array(await file.arrayBuffer());
      assertNotEncrypted(bytes, file.name);
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      state.file = file; state.bytes = bytes; state.pages = doc.numPages;
      doc.destroy();
      els.info.textContent = `Selected: ${file.name} (${formatBytes(file.size)}, ${state.pages} pages)`;
      setStatus("status-stamp", "");
      refresh();
    } catch (err) {
      setStatus("status-stamp", err.name === "PasswordException" ? "This PDF is password-protected. Unlock it first." : err.message, true);
    }
  }

  // Keep the button and hint honest about what will happen
  // Shown under the watermark field so users know non-Latin text is supported
  els.wmText.title = "Hindi, Marathi and Tamil text is supported. Other scripts are not yet.";

  function refresh() {
    const numOn = els.useNum.checked;
    const wmOn = els.useWm.checked && els.wmText.value.trim() !== "";
    let reason = "";
    if (!state.file) reason = "Choose a PDF first.";
    else if (!numOn && !wmOn) reason = "Turn on page numbers, a watermark, or both.";
    else if (numOn && !els.fmt.value.includes("{n}")) reason = "The page-number format must include {n}, for example {n} of {total}.";
    els.hint.textContent = reason;
    els.btn.disabled = reason !== "";
  }
  [els.useNum, els.useWm, els.skip, els.pos, els.fmt, els.wmText, els.angle, els.opacity, els.numerals].forEach((el) => el.addEventListener("input", refresh));
  [els.useNum, els.useWm, els.skip, els.pos, els.angle].forEach((el) => el.addEventListener("change", refresh));
  refresh();

  els.btn.addEventListener("click", async () => {
    try {
      els.btn.disabled = true;
      setStatus("status-stamp", "Stamping pages locally…");
      const opts = {};
      if (els.useNum.checked) opts.numbers = { position: els.pos.value, format: els.fmt.value.trim() || "{n}", skipFirst: els.skip.checked, numerals: els.numerals.value };
      if (els.useWm.checked && els.wmText.value.trim()) {
        opts.watermark = { text: els.wmText.value.trim(), angle: Number(els.angle.value), opacity: Number(els.opacity.value) / 100 };
      }
      // Hindi, Marathi, or Tamil text needs its font; Latin-only text needs nothing extra
      // A non-Western digit set needs its font even when the format text itself is Latin
      const digitSample = opts.numbers?.numerals === "devanagari" ? "१" : opts.numbers?.numerals === "tamil" ? "௧" : "";
      const typed = [opts.numbers?.format || "", opts.watermark?.text || "", digitSample].join(" ");
      const { fonts } = await fontsFor(typed);
      if (fonts) opts.fonts = fonts;
      const blob = await stampPdf(state.bytes, opts);
      const base = state.file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${base}-stamped.pdf`);
      setStatus("status-stamp", `Done! ${state.pages} page(s) stamped (${formatBytes(blob.size)}).`);
    } catch (err) {
      setStatus("status-stamp", err.message, true);
    } finally {
      refresh();
    }
  });
}
