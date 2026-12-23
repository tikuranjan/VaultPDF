// Polar.sh Lifetime Pro ($5 One-Time) License & Feature Gating (VaultPDF)
// Flip PRO_GATING_ENABLED to false if you want all features unlocked during local testing.
import { storageGet, storageSet } from "./i18n.js";

export const PRO_GATING_ENABLED = true;
export const POLAR_ORGANIZATION_ID = ""; // Paste your Polar.sh Organization ID here for live activation
export const POLAR_CHECKOUT_URL = "https://tablelifter.in/vaultpdf#pricing";
const POLAR_ACTIVATE_URL = "https://api.polar.sh/v1/customer-portal/license-keys/activate";
const KEY_RE = /^(?:POLAR|VP|TL)-[A-Z0-9]{4,8}-[A-Z0-9]{4,8}-[A-Z0-9]{4,8}$/i;
const LICENSE_STORAGE_KEY = "vaultpdf_pro_license";

// Free Forever: merge, split, img2pdf, compress (Image KB), organize, export, exif
// Lifetime Pro ($5): pdfcompress, redact, edittext, watermark, forms, compare
export const PRO_TABS = new Set([
  "pdfcompress",
  "redact",
  "edittext",
  "watermark",
  "forms",
  "compare"
]);

export async function getSavedLicense() {
  return await storageGet(LICENSE_STORAGE_KEY, null);
}

export async function isProActive() {
  if (!PRO_GATING_ENABLED) return true;
  const saved = await getSavedLicense();
  return !!(saved && saved.licensed && saved.key);
}

export async function clearSavedLicense() {
  await storageSet(LICENSE_STORAGE_KEY, null);
}

export function maskLicenseKey(key) {
  const s = String(key || "");
  if (s.length <= 10) return s;
  return `${s.slice(0, 6)}••••${s.slice(-4)}`;
}

export async function verifyPolarLicense(rawKey, organizationId = POLAR_ORGANIZATION_ID) {
  const key = String(rawKey || "").trim().toUpperCase();
  if (!KEY_RE.test(key)) {
    return { ok: false, licensed: false, error: "Expected format: POLAR-XXXX-XXXX-XXXX" };
  }

  // Offline/dev fallback when Organization ID is not configured yet
  if (!String(organizationId || "").trim()) {
    const record = { licensed: true, key, mode: "local_dev", activatedAt: new Date().toISOString() };
    await storageSet(LICENSE_STORAGE_KEY, record);
    return { ok: true, licensed: true, mode: "local_dev", key };
  }

  if (typeof chrome !== "undefined" && chrome.permissions?.request) {
    const granted = await chrome.permissions.request({ origins: ["https://api.polar.sh/*"] });
    if (!granted) {
      return { ok: false, licensed: false, error: "Permission to contact api.polar.sh was denied." };
    }
  }

  const resp = await fetch(POLAR_ACTIVATE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      key,
      organization_id: organizationId.trim(),
      label: "VaultPDF Chrome Extension"
    })
  });
  if (!resp.ok) throw new Error(`Polar HTTP ${resp.status}`);
  const data = await resp.json();
  const status = String(data?.status || "").toLowerCase();
  const active = status === "granted" || status === "active";
  if (active) {
    await storageSet(LICENSE_STORAGE_KEY, {
      licensed: true,
      key,
      status,
      mode: "polar_live",
      activatedAt: new Date().toISOString()
    });
  }
  return { ok: active, licensed: active, status, key };
}
