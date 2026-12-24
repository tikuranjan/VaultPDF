// VaultPDF Studio — KYC Watermark & Page/Bates Numbering panel
import { applyWatermarkAndNumbers } from "../engine/pdfWatermark.js";
import { storageGet, storageSet } from "../engine/i18n.js";
import { t as tr } from "../engine/i18n.js";

const PRESET_KEY = "vaultpdf_wm_preset";

export function initWatermarkPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-watermark"),
    input: $("input-watermark"),
    info: $("info-watermark"),
    text: $("wm-text"),
    opacity: $("wm-opacity"),
    size: $("wm-size"),
    color: $("wm-color"),
    angle: $("wm-angle"),
    addNums: $("wm-add-nums"),
    pos: $("wm-num-pos"),
    bates: $("wm-bates"),
    start: $("wm-start"),
    savePreset: $("btn-wm-save-preset"),
    btn: $("btn-watermark")
  };
  if (!els.drop) return;

  let file = null;
  const isPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));

  // Load saved preset on init
  storageGet(PRESET_KEY, null).then((p) => {
    if (!p) return;
    if (p.text !== undefined) els.text.value = p.text;
    if (p.opacity !== undefined) els.opacity.value = p.opacity;
    if (p.size !== undefined) els.size.value = p.size;
    if (p.color !== undefined) els.color.value = p.color;
    if (p.angle !== undefined) els.angle.value = p.angle;
    if (p.bates !== undefined) els.bates.value = p.bates;
  });

  els.savePreset.addEventListener("click", async () => {
    await storageSet(PRESET_KEY, {
      text: els.text.value,
      opacity: els.opacity.value,
      size: els.size.value,
      color: els.color.value,
      angle: els.angle.value,
      bates: els.bates.value
    });
    setStatus("status-watermark", tr("m_watermark_preset_saved_locally_df1b0a"));
  });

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
    setStatus("status-watermark", "");
  }

  els.btn.addEventListener("click", async () => {
    if (!file) return;
    try {
      els.btn.disabled = true;
      setStatus("status-watermark", tr("m_applying_watermark_page_numbers_d1ea46"));
      const bytes = new Uint8Array(await file.arrayBuffer());
      const blob = await applyWatermarkAndNumbers(bytes, window.PDFLib, {
        watermarkText: els.text.value,
        watermarkOpacity: Number(els.opacity.value) / 100,
        watermarkSize: Number(els.size.value),
        watermarkColor: els.color.value,
        watermarkAngle: Number(els.angle.value),
        addPageNumbers: els.addNums.checked,
        pageNumberPos: els.pos.value,
        batesPrefix: els.bates.value,
        startNumber: Number(els.start.value) || 1
      });
      const baseName = file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${baseName}-watermarked.pdf`);
      setStatus("status-watermark", tr("m_done_saved_watermarked_pdf_427ae3", [formatBytes(blob.size)]));
    } catch (err) {
      setStatus("status-watermark", err.message, true);
    } finally {
      els.btn.disabled = !file;
    }
  });
}
