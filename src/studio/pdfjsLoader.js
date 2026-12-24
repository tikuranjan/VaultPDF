import { t as tr } from "../engine/i18n.js";
// Shared, lazy PDF.js loader for Studio panels. Loaded on first use so a missing
// lib/ file only breaks the panel that needs it, not the whole Studio.
//
// Standard font data is bundled in lib/standard_fonts. Without it, PDF.js cannot draw
// PDFs that use non-embedded fonts (Helvetica, Times, Courier), so previews look wrong.
let pdfjsLib = null;

export async function loadPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  try {
    const mod = await import("../../lib/pdf.min.mjs");
    mod.GlobalWorkerOptions.workerSrc = new URL("../../lib/pdf.worker.min.mjs", import.meta.url).href;
    const base = new URL("../../lib/", import.meta.url).href;
    pdfjsLib = {
      GlobalWorkerOptions: mod.GlobalWorkerOptions,
      // Informational messages (for example "Cannot load system font") are not useful to users,
      // so only errors are logged. getDocument takes a verbosity option in this pdf.js build.
      getDocument: (opts) => mod.getDocument({
        standardFontDataUrl: base + "standard_fonts/",
        verbosity: mod.VerbosityLevel.ERRORS,
        ...opts
      })
    };
    return pdfjsLib;
  } catch {
    throw new Error(tr("m_pdf_js_is_missing_4db616"));
  }
}
