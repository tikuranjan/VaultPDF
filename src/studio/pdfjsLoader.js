// Shared, lazy PDF.js loader for Studio panels. Loaded on first use so a missing
// lib/ file only breaks the panel that needs it, not the whole Studio.
//
// Font and CMap data are bundled in lib/. Without them, PDF.js cannot draw PDFs that use
// non-embedded fonts (Helvetica, Arial, ...), which is common in bank statements and forms.
let pdfjsLib = null;

export async function loadPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  try {
    const mod = await import("../../lib/pdf.min.mjs");
    mod.GlobalWorkerOptions.workerSrc = new URL("../../lib/pdf.worker.min.mjs", import.meta.url).href;
    const base = new URL("../../lib/", import.meta.url).href;
    // Wrap getDocument so every caller (engine modules included) gets the bundled font data
    pdfjsLib = {
      GlobalWorkerOptions: mod.GlobalWorkerOptions,
      getDocument: (opts) => mod.getDocument({
        standardFontDataUrl: base + "standard_fonts/",
        cMapUrl: base + "cmaps/",
        cMapPacked: true,
        ...opts
      })
    };
    return pdfjsLib;
  } catch {
    throw new Error("PDF.js is missing from lib/. Re-download the VaultPDF folder, then reload the extension.");
  }
}
