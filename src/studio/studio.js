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
import { LANGUAGES, applyLanguage, storageGet, storageSet, t as tr } from "../engine/i18n.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function createSvg(children, size = 16, strokeWidth = 1.9) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  children.forEach(([tag, attrs]) => {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    svg.appendChild(el);
  });
  return svg;
}

function makeLockIcon() {
  return createSvg([
    ["rect", { x: 3, y: 11, width: 18, height: 11, rx: 2 }],
    ["path", { d: "M7 11V7a5 5 0 0 1 10 0v4" }]
  ], 16, 2);
}

function makeSunIcon() {
  return createSvg([
    ["circle", { cx: 12, cy: 12, r: 5 }],
    ["line", { x1: 12, y1: 1, x2: 12, y2: 3 }],
    ["line", { x1: 12, y1: 21, x2: 12, y2: 23 }],
    ["line", { x1: 4.22, y1: 4.22, x2: 5.64, y2: 5.64 }],
    ["line", { x1: 18.36, y1: 18.36, x2: 19.78, y2: 19.78 }],
    ["line", { x1: 1, y1: 12, x2: 3, y2: 12 }],
    ["line", { x1: 21, y1: 12, x2: 23, y2: 12 }],
    ["line", { x1: 4.22, y1: 19.78, x2: 5.64, y2: 18.36 }],
    ["line", { x1: 18.36, y1: 5.64, x2: 19.78, y2: 4.22 }]
  ], 16, 1.9);
}

function makeMoonIcon() {
  return createSvg([
    ["path", { d: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" }]
  ], 16, 1.9);
}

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

// Keyboard accessibility for all dropzone labels
document.querySelectorAll("label.dropzone").forEach((lbl) => {
  lbl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      lbl.querySelector('input[type="file"]')?.click();
    }
  });
});

// Sidebar collapse (desktop) & slide-over drawer (mobile)
const sidebarToggle = document.getElementById("btn-sidebar-toggle");
const sidebarBackdrop = document.getElementById("sidebar-backdrop");
const isMobile = () => window.matchMedia("(max-width: 860px)").matches;

function syncSidebarExpanded() {
  if (!sidebarToggle) return;
  const expanded = isMobile()
    ? document.body.classList.contains("sidebar-open")
    : !document.body.classList.contains("sidebar-collapsed");
  sidebarToggle.setAttribute("aria-expanded", String(expanded));
}
function closeMobileDrawer() {
  document.body.classList.remove("sidebar-open");
  syncSidebarExpanded();
}
if (sidebarToggle) {
  storageGet("vaultpdf_sidebar_collapsed", false).then((collapsed) => {
    if (!isMobile()) {
      document.body.classList.toggle("sidebar-collapsed", Boolean(collapsed));
    }
    syncSidebarExpanded();
  });
  sidebarToggle.addEventListener("click", () => {
    if (isMobile()) {
      document.body.classList.toggle("sidebar-open");
    } else {
      const collapsed = document.body.classList.toggle("sidebar-collapsed");
      storageSet("vaultpdf_sidebar_collapsed", collapsed);
      setTimeout(() => window.dispatchEvent(new Event("resize")), 220);
    }
    syncSidebarExpanded();
  });
}
sidebarBackdrop?.addEventListener("click", closeMobileDrawer);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.body.classList.contains("sidebar-open")) {
    closeMobileDrawer();
  }
});
window.addEventListener("resize", () => {
  if (!isMobile()) document.body.classList.remove("sidebar-open");
  syncSidebarExpanded();
});

// Tab switching & sidebar keyboard navigation
const tabs = document.querySelectorAll(".tab");
const panels = document.querySelectorAll(".panel");
const sidebarNavTabs = Array.from(document.querySelectorAll('.sidebar-nav [role="tab"]'));

function switchTab(name) {
  if (!document.getElementById(`panel-${name}`)) return;
  tabs.forEach((t) => {
    const active = t.dataset.tab === name;
    t.classList.toggle("active", active);
    if (t.getAttribute("role") === "tab") t.setAttribute("aria-selected", String(active));
  });
  panels.forEach((p) => p.classList.toggle("active", p.id === `panel-${name}`));
  if (isMobile()) closeMobileDrawer();
}
tabs.forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));
document.querySelectorAll("[data-goto-tab]").forEach((el) => {
  el.addEventListener("click", () => switchTab(el.dataset.gotoTab));
});

document.querySelector(".sidebar-nav")?.addEventListener("keydown", (e) => {
  const idx = sidebarNavTabs.indexOf(document.activeElement);
  if (idx === -1) return;
  let next = -1;
  if (e.key === "ArrowDown") next = (idx + 1) % sidebarNavTabs.length;
  else if (e.key === "ArrowUp") next = (idx - 1 + sidebarNavTabs.length) % sidebarNavTabs.length;
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = sidebarNavTabs.length - 1;
  if (next !== -1) {
    e.preventDefault();
    sidebarNavTabs[next].focus();
    switchTab(sidebarNavTabs[next].dataset.tab);
  }
});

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
  setStatus("status-merge", mergeFiles.length ? tr("m_0_pdf_s_ready_439661", [mergeFiles.length]) : "");
});
document.getElementById("btn-merge").addEventListener("click", async () => {
  try {
    setStatus("status-merge", tr("m_merging_pdfs_locally_2f6165"));
    const strip = document.getElementById("merge-strip-meta").checked;
    const blob = await mergePdfs(mergeFiles, { stripMetadata: strip });
    downloadBlob(blob, "vaultpdf-merged.pdf");
    setStatus("status-merge", tr("m_done_merged_0_pdfs_db356f", [mergeFiles.length, formatBytes(blob.size)]));
  } catch (err) {
    setStatus("status-merge", err.message, true);
  }
});

// --- 2. SPLIT PDF ---
let splitFile = null;
bindDropzone("drop-split", "input-split", (files) => {
  splitFile = files[0] || null;
  document.getElementById("info-split").textContent = splitFile ? tr("m_selected_0_1_6242eb", [splitFile.name, formatBytes(splitFile.size)]) : "";
  document.getElementById("btn-split").disabled = !splitFile;
  setStatus("status-split", "");
});
document.getElementById("btn-split").addEventListener("click", async () => {
  try {
    setStatus("status-split", tr("m_extracting_pages_locally_f2b583"));
    const range = document.getElementById("split-range").value;
    const { blob, pageCount, totalPages } = await splitPdf(splitFile, range);
    downloadBlob(blob, "vaultpdf-extracted.pdf");
    setStatus("status-split", tr("m_done_extracted_0_of_ad017f", [pageCount, totalPages, formatBytes(blob.size)]));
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
  setStatus("status-img2pdf", img2PdfFiles.length ? tr("m_0_image_s_ready_a85964", [img2PdfFiles.length]) : "");
});
document.getElementById("btn-img2pdf").addEventListener("click", async () => {
  try {
    setStatus("status-img2pdf", tr("m_building_pdf_locally_stripping_d9d387"));
    const pageSize = document.getElementById("img2pdf-size").value;
    const blob = await imagesToPdf(img2PdfFiles, { pageSize });
    downloadBlob(blob, "vaultpdf-images.pdf");
    setStatus("status-img2pdf", tr("m_done_created_0_page_177ea1", [img2PdfFiles.length, formatBytes(blob.size)]));
  } catch (err) {
    setStatus("status-img2pdf", err.message, true);
  }
});

// --- 4. EXACT-KB COMPRESS ---
let compressFile = null;
bindDropzone("drop-compress", "input-compress", (files) => {
  compressFile = files[0] || null;
  document.getElementById("info-compress").textContent = compressFile ? tr("m_selected_0_1_6242eb", [compressFile.name, formatBytes(compressFile.size)]) : "";
  document.getElementById("btn-compress").disabled = !compressFile;
  setStatus("status-compress", "");
});
document.getElementById("btn-compress").addEventListener("click", async () => {
  try {
    const targetKB = Number(document.getElementById("compress-kb").value) || 200;
    const fmt = document.getElementById("compress-fmt").value;
    const ext = fmt === "image/webp" ? "webp" : "jpg";
    setStatus("status-compress", tr("m_compressing_under_0_kb_eb05a0", [targetKB]));
    const res = await compressToTargetKB(compressFile, targetKB, fmt);
    const pct = Math.max(0, Math.round((1 - res.finalBytes / res.originalBytes) * 100));
    downloadBlob(res.blob, `vaultpdf-compressed.${ext}`);
    const summary = `${formatBytes(res.originalBytes)} → ${formatBytes(res.finalBytes)} (${pct}% smaller, ${res.width}×${res.height}px, EXIF stripped).`;
    if (res.targetMet) setStatus("status-compress", tr("m_done_0_d90df1", [summary]));
    else setStatus("status-compress", tr("m_could_not_reach_0_83a377", [targetKB, summary]), true);
  } catch (err) {
    setStatus("status-compress", err.message, true);
  }
});

// --- 5. EXIF STRIP & CONVERT ---
let exifFile = null;
bindDropzone("drop-exif", "input-exif", (files) => {
  exifFile = files[0] || null;
  document.getElementById("info-exif").textContent = exifFile ? tr("m_selected_0_1_6242eb", [exifFile.name, formatBytes(exifFile.size)]) : "";
  document.getElementById("btn-exif").disabled = !exifFile;
  setStatus("status-exif", "");
});
document.getElementById("btn-exif").addEventListener("click", async () => {
  try {
    const fmt = document.getElementById("exif-fmt").value;
    const ext = fmt === "image/png" ? "png" : fmt === "image/webp" ? "webp" : "jpg";
    setStatus("status-exif", tr("m_stripping_exif_gps_converting_41fae8"));
    const { blob, width, height } = await convertAndStripExif(exifFile, { format: fmt, quality: 0.92 });
    downloadBlob(blob, `vaultpdf-clean.${ext}`);
    setStatus("status-exif", tr("m_done_saved_clean_0_1e180f", [ext.toUpperCase(), formatBytes(blob.size), width, height]));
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
        ? tr("m_lifetime_pro_active_0_5acfd0", [maskLicenseKey(saved.key)])
        : tr("m_lifetime_pro_active_all_0af1cb");
    } else {
      badge.className = "callout warn";
      badge.textContent = tr("m_plan_free_tier_upgrade_792950");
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
        const msgWrap = document.createElement("span");
        msgWrap.className = "pro-gate-msg";
        const msg = document.createElement("span");
        msg.textContent = tr("m_lifetime_pro_5_one_74bb0b");
        msgWrap.append(makeLockIcon(), msg);
        const cta = document.createElement("button");
        cta.type = "button";
        cta.className = "btn primary btn-sm";
        cta.textContent = tr("m_unlock_pro_009c0f");
        cta.addEventListener("click", () => switchTab("settings"));
        banner.append(msgWrap, cta);
        const anchor = panel.querySelector(".panel-head") || panel.querySelector(".sub");
        if (anchor) anchor.after(banner); else panel.prepend(banner);
      }
    } else if (banner) {
      banner.remove();
    }
  });
}

document.getElementById("btn-pro-check").addEventListener("click", async () => {
  try {
    const key = document.getElementById("pro-key").value;
    setStatus("status-pro", tr("m_validating_license_key_10d62f"));
    const res = await verifyPolarLicense(key);
    if (!res.ok) {
      setStatus("status-pro", res.error || tr("m_invalid_license_key_44ec0a"), true);
    } else {
      await refreshProUi();
      setStatus(
        "status-pro",
        res.mode === "local_dev"
          ? tr("m_lifetime_pro_unlocked_locally_7b4c15", [maskLicenseKey(res.key)])
          : tr("m_lifetime_pro_activated_0_9be93d", [maskLicenseKey(res.key)])
      );
    }
  } catch (err) {
    setStatus("status-pro", err.message, true);
  }
});

document.getElementById("btn-pro-clear")?.addEventListener("click", async () => {
  await clearSavedLicense();
  await refreshProUi();
  setStatus("status-pro", tr("m_license_deactivated_on_this_dedc55"));
});

refreshProUi();

// --- 7–11. PANELS ---
initRedactPanel({ setStatus, downloadBlob, formatBytes });
initThumbnailGrid({ setStatus, downloadBlob, formatBytes });
initExportPanel({ setStatus, downloadBlob, formatBytes });
initTextEditPanel({ setStatus, downloadBlob, formatBytes });
initPdfCompressPanel({ setStatus, downloadBlob, formatBytes });
initWatermarkPanel({ setStatus, downloadBlob, formatBytes });
initFormsPanel({ setStatus, downloadBlob, formatBytes });
initComparePanel({ setStatus, formatBytes });

// --- 12. 15-LANGUAGE I18N & LIGHT/DARK THEME ---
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
  const syncThemeIcon = (isLight) => {
    themeBtn.replaceChildren(isLight ? makeMoonIcon() : makeSunIcon());
  };
  storageGet("vaultpdf_theme", "dark").then((t) => {
    const isLight = t === "light";
    document.body.classList.toggle("light", isLight);
    syncThemeIcon(isLight);
  });
  themeBtn.addEventListener("click", () => {
    const isLight = document.body.classList.toggle("light");
    syncThemeIcon(isLight);
    storageSet("vaultpdf_theme", isLight ? "light" : "dark");
  });
}
