// VaultPDF page editor (pdf-lib, fully offline).
// Adds content on top of existing pages: text, highlights, boxes, freehand pen strokes,
// images, and white-out covers. Edits use normalized coordinates (0..1, top-left origin)
// relative to the page, the same convention as redaction.
//
// Limits (stated in the UI too):
// - Existing text is not edited in place. Use white-out plus new text to replace wording.
// - White-out only covers text visually. The text stays selectable. Use Redact & Sign to remove it.
// - Pages with a /Rotate setting are not editable yet.
import { assertNotEncrypted } from "./pdfOps.js";
import { createTextFaces } from "./pdfText.js";

const TYPES = ["text", "highlight", "box", "whiteout", "pen", "image"];

/**
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {Array<object>} edits
 *   text:      { page, type:'text', x, y, text, size, color:[r,g,b] }        (x,y = top-left of the text)
 *   highlight: { page, type:'highlight', x, y, w, h, color }
 *   box:       { page, type:'box', x, y, w, h, color, width }
 *   whiteout:  { page, type:'whiteout', x, y, w, h }
 *   pen:       { page, type:'pen', points:[[x,y],...], color, width }
 *   image:     { page, type:'image', x, y, w, h, bytes, kind:'png'|'jpg' }
 * @param {object} [opts] { fonts } passed to createTextFaces for Indic text
 */
export async function applyEdits(bytes, edits, { fonts = {} } = {}) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error("pdf-lib is missing from lib/. Re-download the VaultPDF folder, then reload.");
  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  assertNotEncrypted(u8);
  if (!edits || edits.length === 0) throw new Error("Nothing to apply yet.");

  const doc = await PDFDocument.load(u8, { ignoreEncryption: true, updateMetadata: false });
  const pages = doc.getPages();
  for (const e of edits) {
    if (!TYPES.includes(e.type)) throw new Error(`Unknown edit type "${e.type}".`);
    if (!Number.isInteger(e.page) || e.page < 0 || e.page >= pages.length) throw new Error(`Page ${(e.page ?? 0) + 1} does not exist.`);
    if (pages[e.page].getRotation().angle !== 0) {
      throw new Error(`Page ${e.page + 1} is rotated. Editing rotated pages is not supported yet.`);
    }
  }

  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const text = await createTextFaces(doc, helvetica, fonts);
  const color = (c, fallback) => (Array.isArray(c) ? rgb(...c) : rgb(...fallback));
  const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0));

  for (const e of edits) {
    const page = pages[e.page];
    const { width: W, height: H } = page.getSize();
    // Convert normalized top-left coordinates to PDF space (bottom-left origin)
    const X = (u) => clamp(u) * W;
    const Y = (v) => H - clamp(v) * H;
    const rect = (w, h) => ({ x: X(e.x), y: Y(e.y) - clamp(h) * H, width: clamp(w) * W, height: clamp(h) * H });

    if (e.type === "text") {
      const size = Math.min(200, Math.max(6, Number(e.size) || 14));
      const str = String(e.text ?? "").slice(0, 400);
      if (!str.trim()) throw new Error("A text edit is empty.");
      // Place the first baseline one line below the top edge
      text.draw(page, str, { x: X(e.x), y: Y(e.y) - size, size, color: color(e.color, [0, 0, 0]) });
    } else if (e.type === "highlight") {
      page.drawRectangle({ ...rect(e.w, e.h), color: color(e.color, [1, 0.92, 0.23]), opacity: 0.35, borderWidth: 0 });
    } else if (e.type === "box") {
      page.drawRectangle({ ...rect(e.w, e.h), borderColor: color(e.color, [0.9, 0.1, 0.2]), borderWidth: Math.min(10, Math.max(0.5, Number(e.width) || 2)) });
    } else if (e.type === "whiteout") {
      page.drawRectangle({ ...rect(e.w, e.h), color: rgb(1, 1, 1), borderWidth: 0 });
    } else if (e.type === "pen") {
      const pts = (e.points || []).map(([u, v]) => [X(u), Y(v)]);
      const width = Math.min(20, Math.max(0.5, Number(e.width) || 2));
      for (let i = 1; i < pts.length; i++) {
        page.drawLine({ start: { x: pts[i - 1][0], y: pts[i - 1][1] }, end: { x: pts[i][0], y: pts[i][1] }, thickness: width, color: color(e.color, [0.05, 0.1, 0.9]) });
      }
    } else if (e.type === "image") {
      if (!e.bytes) throw new Error("An image edit has no image.");
      const img = e.kind === "jpg" ? await doc.embedJpg(e.bytes) : await doc.embedPng(e.bytes);
      const r = rect(e.w, e.h);
      page.drawImage(img, { x: r.x, y: r.y, width: r.width, height: r.height });
    }
  }
  const out = await doc.save({ updateFieldAppearances: false });
  return new Blob([out], { type: "application/pdf" });
}
