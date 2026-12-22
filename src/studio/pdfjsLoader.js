// Shared, lazy PDF.js loader for Studio panels. Loaded on first use so a missing
// lib/ file only breaks the panel that needs it, not the whole Studio.
let pdfjsLib = null;

export async function loadPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  try {
    const mod = await import("../../lib/pdf.min.mjs");
    mod.GlobalWorkerOptions.workerSrc = new URL("../../lib/pdf.worker.min.mjs", import.meta.url).href;
    pdfjsLib = mod;
    return mod;
  } catch {
    throw new Error("PDF.js is missing from lib/. Re-download the VaultPDF folder, then reload the extension.");
  }
}
