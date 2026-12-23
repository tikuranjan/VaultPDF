import { formatBytes, convertAndStripExif, compressToTargetKB } from "../engine/imageOps.js";
import { hasPdfLib, imagesToPdf, mergePdfs, splitPdf } from "../engine/pdfOps.js";
import { PRO_TABS, isProActive, getSavedLicense, clearSavedLicense, maskLicenseKey, verifyPolarLicense } from "../engine/proLicense.js";
import { initRedactPanel } from "./redactPanel.js";
import { initThumbnailGrid } from "./thumbnailGrid.js";
import { initExportPanel } from "./exportPanel.js";
import { initTextEditPanel } from "./textEditPanel.js";
import { initPdfCompressPanel } from "./pdfCompressPanel.js";
import { initWatermarkPanel } from "./watermarkPanel.js";
import { initFormsPanel } from "./formsPanel.js";
import { initComparePanel } from "./comparePanel.js";
import { LANGUAGES, applyLanguage, storageGet, storageSet } from "../engine/i18n.js";

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function renderFileList(ulId, files) {
  const ul = document.getElementById(ulId);
  ul.textContent = "";
  files.forEach((f, i) => {
    const li = document.createElement("li");
    const nameSpan = document.createElement("span");
    nameSpan.textContent = `${i + 1}. ${f.name}`;
    const sizeSpan = document.createElement("span");
    sizeSpan.textContent = formatBytes(f.size);
    li.append(nameSpan, sizeSpan);
    ul.appendChild(li);
  });
}

function setStatus(id, msg, isErr = false) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.classList.toggle("err", isErr);
}

function bindDropzone(dropId, inputId, onFiles) {
  const drop = document.getElementById(dropId);
  const input = document.getElementById(inputId);
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("dragover"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("dragover");
    if (e.dataTransfer?.files?.length) onFiles(Array.from(e.dataTransfer.files));
  });
  input.addEventListener("change", () => {
    if (input.files?.length) onFiles(Array.from(input.files));
  });
}

// Tab switching
const tabs = document.querySelectorAll(".tab");
const panels = document.querySelectorAll(".panel");
function switchTab(name) {
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  panels.forEach((p) => p.classList.toggle("active", p.id === `panel-${name}`));
}
tabs.forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));

// Check URL params (?tool=...)
const params = new URLSearchParams(location.search);
if (params.get("tool")) switchTab(params.get("tool"));

// Show pdf-lib setup banner if lib/pdf-lib.min.js is not present yet
if (!hasPdfLib()) {
  document.getElementById("pdflib-banner-merge").hidden = false;
  document.getElementById("pdflib-banner-split").hidden = false;
}

// --- 1. MERGE PDF ---
let mergeFiles = [];
bindDropzone("drop-merge", "input-merge", (files) => {
  mergeFiles = files.filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
  renderFileList("list-merge", mergeFiles);
  document.getElementById("btn-merge").disabled = mergeFiles.length < 2;
  setStatus("status-merge", mergeFiles.length ? `${mergeFiles.length} PDF(s) ready.` : "");
});
document.getElementById("btn-merge").addEventListener("click", async () => {
  try {
    setStatus("status-merge", "Merging PDFs locally...");
    const strip = document.getElementById("merge-strip-meta").checked;
    const blob = await mergePdfs(mergeFiles, { stripMetadata: strip });
    downloadBlob(blob, "vaultpdf-merged.pdf");
    setStatus("status-merge", `Done! Merged ${mergeFiles.length} PDFs (${formatBytes(blob.size)}).`);
  } catch (err) {
    setStatus("status-merge", err.message, true);
  }
});

// --- 2. SPLIT PDF ---
let splitFile = null;
bindDropzone("drop-split", "input-split", (files) => {
  splitFile = files[0] || null;
  document.getElementById("info-split").textContent = splitFile ? `Selected: ${splitFile.name} (${formatBytes(splitFile.size)})` : "";
  document.getElementById("btn-split").disabled = !splitFile;
  setStatus("status-split", "");
});
document.getElementById("btn-split").addEventListener("click", async () => {
  try {
    setStatus("status-split", "Extracting pages locally...");
    const range = document.getElementById("split-range").value;
    const { blob, pageCount, totalPages } = await splitPdf(splitFile, range);
    downloadBlob(blob, "vaultpdf-extracted.pdf");
    setStatus("status-split", `Done! Extracted ${pageCount} of ${totalPages} pages (${formatBytes(blob.size)}).`);
  } catch (err) {
    setStatus("status-split", err.message, true);
  }
});

// --- 3. IMAGES -> PDF ---
let img2PdfFiles = [];
bindDropzone("drop-img2pdf", "input-img2pdf", (files) => {
  img2PdfFiles = files.filter((f) => f.type.startsWith("image/"));
  renderFileList("list-img2pdf", img2PdfFiles);
  document.getElementById("btn-img2pdf").disabled = img2PdfFiles.length === 0;
  setStatus("status-img2pdf", img2PdfFiles.length ? `${img2PdfFiles.length} image(s) ready.` : "");
});
document.getElementById("btn-img2pdf").addEventListener("click", async () => {
  try {
    setStatus("status-img2pdf", "Building PDF locally (stripping EXIF)...");
    const pageSize = document.getElementById("img2pdf-size").value;
    const blob = await imagesToPdf(img2PdfFiles, { pageSize });
    downloadBlob(blob, "vaultpdf-images.pdf");
    setStatus("status-img2pdf", `Done! Created ${img2PdfFiles.length}-page PDF (${formatBytes(blob.size)}).`);
  } catch (err) {
    setStatus("status-img2pdf", err.message, true);
  }
});

// --- 4. EXACT-KB COMPRESS ---
let compressFile = null;
bindDropzone("drop-compress", "input-compress", (files) => {
  compressFile = files[0] || null;
  document.getElementById("info-compress").textContent = compressFile ? `Selected: ${compressFile.name} (${formatBytes(compressFile.size)})` : "";
  document.getElementById("btn-compress").disabled = !compressFile;
  setStatus("status-compress", "");
});
document.getElementById("btn-compress").addEventListener("click", async () => {
  try {
    const targetKB = Number(document.getElementById("compress-kb").value) || 200;
    const fmt = document.getElementById("compress-fmt").value;
    const ext = fmt === "image/webp" ? "webp" : "jpg";
    setStatus("status-compress", `Compressing under ${targetKB} KB locally...`);
    const res = await compressToTargetKB(compressFile, targetKB, fmt);
    const pct = Math.max(0, Math.round((1 - res.finalBytes / res.originalBytes) * 100));
    downloadBlob(res.blob, `vaultpdf-compressed.${ext}`);
    const summary = `${formatBytes(res.originalBytes)} → ${formatBytes(res.finalBytes)} (${pct}% smaller, ${res.width}×${res.height}px, EXIF stripped).`;
    if (res.targetMet) {
      setStatus("status-compress", `Done! ${summary}`);
    } else {
      setStatus("status-compress", `Could not reach ${targetKB} KB even at the smallest size. Saved best result: ${summary}`, true);
    }
  } catch (err) {
    setStatus("status-compress", err.message, true);
  }
});

// --- 5. EXIF STRIP & CONVERT ---
let exifFile = null;
bindDropzone("drop-exif", "input-exif", (files) => {
  exifFile = files[0] || null;
  document.getElementById("info-exif").textContent = exifFile ? `Selected: ${exifFile.name} (${formatBytes(exifFile.size)})` : "";
  document.getElementById("btn-exif").disabled = !exifFile;
  setStatus("status-exif", "");
});
document.getElementById("btn-exif").addEventListener("click", async () => {
  try {
    const fmt = document.getElementById("exif-fmt").value;
    const ext = fmt === "image/png" ? "png" : fmt === "image/webp" ? "webp" : "jpg";
    setStatus("status-exif", "Stripping EXIF/GPS & converting locally...");
    const { blob, width, height } = await convertAndStripExif(exifFile, { format: fmt, quality: 0.92 });
    downloadBlob(blob, `vaultpdf-clean.${ext}`);
    setStatus("status-exif", `Done! Saved clean ${ext.toUpperCase()} (${formatBytes(blob.size)}, ${width}×${height}px, zero EXIF).`);
  } catch (err) {
    setStatus("status-exif", err.message, true);
  }
});

// --- 6. POLAR LIFETIME PRO GATING & LICENSE ACTIVATION ---
async function refreshProUi() {
  const unlocked = await isProActive();
  const saved = await getSavedLicense();
  document.body.classList.toggle("pro-unlocked", unlocked);

  const badge = document.getElementById("pro-badge-status");
  const clearBtn = document.getElementById("btn-pro-clear");
  if (badge) {
    if (unlocked) {
      badge.className = "callout ok";
      badge.textContent = saved?.key
        ? `Lifetime Pro Active (${maskLicenseKey(saved.key)}) · Works 100% offline`
        : "Lifetime Pro Active · All features unlocked";
    } else {
      badge.className = "callout warn";
      badge.textContent = "Plan: Free Tier — Upgrade once ($5 Lifetime Pro) to unlock PDF KB, Redact & PII, Edit Text, Watermarks, Forms, and Compare.";
    }
  }
  if (clearBtn) clearBtn.hidden = !(saved && saved.licensed);

  PRO_TABS.forEach((tabName) => {
    const panel = document.getElementById(`panel-${tabName}`);
    if (!panel) return;
    panel.classList.toggle("is-pro-locked", !unlocked);
    let banner = panel.querySelector(".pro-gate-banner");
    if (!unlocked) {
      if (!banner) {
        banner = document.createElement("div");
        banner.className = "pro-gate-banner";
        const msg = document.createElement("span");
        msg.textContent = "Lifetime Pro ($5 one-time) unlocks this tool 100% offline with zero subscriptions.";
        const cta = document.createElement("button");
        cta.type = "button";
        cta.className = "btn primary btn-sm";
        cta.textContent = "Unlock Pro →";
        cta.addEventListener("click", () => switchTab("settings"));
        banner.append(msg, cta);
        const sub = panel.querySelector(".sub");
        if (sub) sub.after(banner); else panel.prepend(banner);
      }
    } else if (banner) {
      banner.remove();
    }
  });
}

document.getElementById("btn-pro-check").addEventListener("click", async () => {
  try {
    const key = document.getElementById("pro-key").value;
    setStatus("status-pro", "Validating license key…");
    const res = await verifyPolarLicense(key);
    if (!res.ok) {
      setStatus("status-pro", res.error || "Invalid license key.", true);
    } else {
      await refreshProUi();
      setStatus(
        "status-pro",
        res.mode === "local_dev"
          ? `Lifetime Pro unlocked locally (${maskLicenseKey(res.key)}). Add POLAR_ORGANIZATION_ID in proLicense.js before store launch.`
          : `Lifetime Pro activated (${maskLicenseKey(res.key)})! Cached locally for offline use.`
      );
    }
  } catch (err) {
    setStatus("status-pro", err.message, true);
  }
});

document.getElementById("btn-pro-clear")?.addEventListener("click", async () => {
  await clearSavedLicense();
  await refreshProUi();
  setStatus("status-pro", "License deactivated on this device.");
});

refreshProUi();

// --- 7. REDACT & SIGN ---
initRedactPanel({ setStatus, downloadBlob, formatBytes });

// --- 8. ORGANIZE PAGES ---
initThumbnailGrid({ setStatus, downloadBlob, formatBytes });

// --- 9. PDF EXPORT & METADATA ---
initExportPanel({ setStatus, downloadBlob, formatBytes });

// --- 10. EDIT TEXT & WHITEOUT ---
initTextEditPanel({ setStatus, downloadBlob, formatBytes });

// --- 11. PDF EXACT-KB COMPRESS, WATERMARK, FORMS, COMPARE ---
initPdfCompressPanel({ setStatus, downloadBlob, formatBytes });
initWatermarkPanel({ setStatus, downloadBlob, formatBytes });
initFormsPanel({ setStatus, downloadBlob, formatBytes });
initComparePanel({ setStatus, formatBytes });

// --- 12. 14-LANGUAGE I18N & LIGHT/DARK THEME ---
const langSelects = [
  document.getElementById("lang-select"),
  document.getElementById("settings-lang-select")
].filter(Boolean);

if (langSelects.length) {
  langSelects.forEach((sel) => {
    Object.entries(LANGUAGES).forEach(([code, info]) => {
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = info.label;
      sel.appendChild(opt);
    });
    sel.addEventListener("change", () => {
      const val = sel.value;
      langSelects.forEach((s) => { s.value = val; });
      applyLanguage(val);
      storageSet("vaultpdf_lang", val);
    });
  });
  storageGet("vaultpdf_lang", "en").then((saved) => {
    const val = saved in LANGUAGES ? saved : "en";
    langSelects.forEach((s) => { s.value = val; });
    applyLanguage(val);
  });
}

const themeBtn = document.getElementById("btn-theme");
if (themeBtn) {
  storageGet("vaultpdf_theme", "dark").then((t) => {
    document.body.classList.toggle("light", t === "light");
  });
  themeBtn.addEventListener("click", () => {
    const isLight = document.body.classList.toggle("light");
    storageSet("vaultpdf_theme", isLight ? "light" : "dark");
  });
}
