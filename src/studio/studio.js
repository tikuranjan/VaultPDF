import { formatBytes, convertAndStripExif, compressToTargetKB } from "../engine/imageOps.js";
import { hasPdfLib, imagesToPdf, mergePdfs, splitPdf } from "../engine/pdfOps.js";
import { verifyPolarLicense } from "../engine/proLicense.js";
import { initRedactPanel } from "./redactPanel.js";
import { initThumbnailGrid } from "./thumbnailGrid.js";
import { initExportPanel } from "./exportPanel.js";

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  const ul = document.getElementById("list-merge");
  ul.innerHTML = mergeFiles.map((f, i) => `<li><span>${i + 1}. ${f.name}</span><span>${formatBytes(f.size)}</span></li>`).join("");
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
  const ul = document.getElementById("list-img2pdf");
  ul.innerHTML = img2PdfFiles.map((f, i) => `<li><span>${i + 1}. ${f.name}</span><span>${formatBytes(f.size)}</span></li>`).join("");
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

// --- 6. POLAR PRO KEY CHECK ---
document.getElementById("btn-pro-check").addEventListener("click", async () => {
  try {
    const key = document.getElementById("pro-key").value;
    const res = await verifyPolarLicense(key);
    if (!res.ok) {
      setStatus("status-pro", res.error || "Invalid key.", true);
    } else {
      setStatus("status-pro", `Key format valid (${res.key}). Add your Polar Organization ID in proLicense.js for live verification.`);
    }
  } catch (err) {
    setStatus("status-pro", err.message, true);
  }
});

// --- 7. REDACT & SIGN ---
initRedactPanel({ setStatus, downloadBlob, formatBytes });

// --- 8. ORGANIZE PAGES ---
initThumbnailGrid({ setStatus, downloadBlob, formatBytes });

// --- 9. PDF EXPORT & METADATA ---
initExportPanel({ setStatus, downloadBlob, formatBytes });
