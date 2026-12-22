// Polar.sh License Verification (VaultPDF)
// PRO_GATING_ENABLED is false for starter v1.0; flip to true when enabling $5 Lifetime Pro.
export const PRO_GATING_ENABLED = false;
const POLAR_ACTIVATE_URL = "https://api.polar.sh/v1/customer-portal/license-keys/activate";
const KEY_RE = /^(?:POLAR|VP|TL)-[A-Z0-9]{4,8}-[A-Z0-9]{4,8}-[A-Z0-9]{4,8}$/i;

export async function verifyPolarLicense(rawKey, organizationId = "") {
  const key = String(rawKey || "").trim().toUpperCase();
  if (!KEY_RE.test(key)) {
    return { ok: false, licensed: false, error: "Expected format: POLAR-XXXX-XXXX-XXXX" };
  }
  if (!organizationId.trim()) {
    return { ok: true, licensed: false, mode: "format_only", key };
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
  return { ok: active, licensed: active, status, key };
}
