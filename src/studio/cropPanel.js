// VaultPDF Studio — Crop & Flatten panel
import { cropPdf, flattenForms } from "../engine/pdfCrop.js";
import { assertNotEncrypted } from "../engine/pdfOps.js";
import { loadPdfJs } from "./pdfjsLoader.js";

export function initCropPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-crop"), input: $("input-crop"), info: $("info-crop"),
    top: $("crop-top"), bottom: $("crop-bottom"), left: $("crop-left"), right: $("crop-right"),
    cropBtn: $("btn-crop"), flatBtn: $("btn-flatten"), hint: $("crop-hint")
  };
  if (!els.drop) return;

  const state = { file: null, bytes: null, pages: 0, fields: null };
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
      setStatus("status-crop", "Reading PDF locally…");
      const bytes = new Uint8Array(await file.arrayBuffer());
      assertNotEncrypted(bytes, file.name);
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: bytes.slice(0) }).promise;
      state.file = file; state.bytes = bytes; state.pages = doc.numPages;
      doc.destroy();
      // Count fillable fields, so the flatten button can say what it will do
      const PDFLib = window.PDFLib;
      const pd = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
      state.fields = pd.getForm().getFields().length;
      els.info.textContent = `Selected: ${file.name} (${formatBytes(file.size)}, ${state.pages} pages, ${state.fields} form field(s))`;
      setStatus("status-crop", "");
      refresh();
    } catch (err) {
      setStatus("status-crop", err.name === "PasswordException" ? "This PDF is password-protected. Unlock it first." : err.message, true);
    }
  }

  function margins() {
    return { top: Number(els.top.value) || 0, bottom: Number(els.bottom.value) || 0, left: Number(els.left.value) || 0, right: Number(els.right.value) || 0 };
  }

  function refresh() {
    const m = margins();
    const anyCrop = Object.values(m).some((v) => v > 0);
    let reason = "";
    if (!state.file) reason = "Choose a PDF first.";
    else if (Object.values(m).some((v) => v < 0 || v > 40)) reason = "Each margin must be between 0% and 40%.";
    els.cropBtn.disabled = !state.file || !anyCrop || reason !== "";
    els.flatBtn.disabled = !state.file || !state.fields;
    if (!reason && state.file && !anyCrop) reason = "Set a margin above 0% to crop.";
    if (state.file && state.fields === 0) reason = reason || "This PDF has no fillable form fields to flatten.";
    els.hint.textContent = reason;
  }
  [els.top, els.bottom, els.left, els.right].forEach((el) => el.addEventListener("input", refresh));

  els.cropBtn.addEventListener("click", async () => {
    try {
      els.cropBtn.disabled = true;
      setStatus("status-crop", "Cropping pages locally…");
      const blob = await cropPdf(state.bytes, margins());
      downloadBlob(blob, `${state.file.name.replace(/\.pdf$/i, "")}-cropped.pdf`);
      setStatus("status-crop", `Done! ${state.pages} page(s) cropped (${formatBytes(blob.size)}).`);
    } catch (err) {
      setStatus("status-crop", err.message, true);
    } finally { refresh(); }
  });

  els.flatBtn.addEventListener("click", async () => {
    try {
      els.flatBtn.disabled = true;
      setStatus("status-crop", "Flattening form fields locally…");
      const { blob, fields } = await flattenForms(state.bytes);
      downloadBlob(blob, `${state.file.name.replace(/\.pdf$/i, "")}-flat.pdf`);
      setStatus("status-crop", `Done! ${fields} form field(s) flattened. The form can no longer be edited.`);
    } catch (err) {
      setStatus("status-crop", err.message, true);
    } finally { refresh(); }
  });

  refresh();
}
