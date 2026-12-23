// VaultPDF multilingual text for PDF stamps (pdf-lib + fontkit, fully offline).
//
// Helvetica (standard, built into every PDF reader) covers Latin only. For Devanagari (Hindi, Marathi)
// and Tamil we embed bundled Noto Sans subsets. Text is split into runs, one run per script, so each
// character is drawn with a font that actually has its glyph. Spaces go with the script around them.

const SCRIPTS = {
  deva: [[0x0900, 0x097f], [0xa8e0, 0xa8ff]],
  tamil: [[0x0b80, 0x0bff]]
};

function scriptOf(ch) {
  const cp = ch.codePointAt(0);
  for (const [name, ranges] of Object.entries(SCRIPTS)) {
    if (ranges.some(([a, b]) => cp >= a && cp <= b)) return name;
  }
  return null;
}

/**
 * Creates text faces for a document.
 * @param {PDFDocument} doc
 * @param {PDFFont} helvetica  Standard Helvetica (already embedded by the caller)
 * @param {object} [fonts]     { deva?: Uint8Array, devaLatin?: Uint8Array, tamil?: Uint8Array }
 */
export async function createTextFaces(doc, helvetica, fonts = {}) {
  const fontkit = window.fontkit;
  const faces = { latin: helvetica, latinFallback: null, deva: null, tamil: null };
  const needsFontkit = Object.values(fonts).some(Boolean);
  if (needsFontkit) {
    if (!fontkit) throw new Error("fontkit is missing from lib/. Re-download the VaultPDF folder, then reload.");
    doc.registerFontkit(fontkit);
  }
  if (fonts.devaLatin) faces.latinFallback = await doc.embedFont(fonts.devaLatin, { subset: true });
  if (fonts.deva) faces.deva = await doc.embedFont(fonts.deva, { subset: true });
  if (fonts.tamil) faces.tamil = await doc.embedFont(fonts.tamil, { subset: true });
  return {
    /** Splits text into [{text, font}] runs. */
    runs(text) {
      const chars = [...String(text)];
      // Tag each character: script name, or "latin" for everything else (ignoring whitespace for now)
      const tags = chars.map((ch) => (/\s/.test(ch) ? null : scriptOf(ch) || "latin"));
      // Whitespace joins the run of the character before it (or the next one at the start)
      let last = tags.find((t) => t) || "latin";
      for (let i = 0; i < tags.length; i++) {
        if (tags[i] === null) tags[i] = last; else last = tags[i];
      }
      const out = [];
      chars.forEach((ch, i) => {
        const tag = tags[i];
        const prev = out[out.length - 1];
        if (prev && prev.tag === tag) prev.text += ch;
        else out.push({ tag, text: ch });
      });
      return out.map((r) => ({ text: r.text, font: this.fontFor(r.tag, r.text) }));
    },
    fontFor(tag, text) {
      if (tag === "deva") {
        if (!faces.deva) throw new Error("Hindi/Marathi text needs the Devanagari font, which is missing from lib/fonts/.");
        return faces.deva;
      }
      if (tag === "tamil") {
        if (!faces.tamil) throw new Error("Tamil text needs the Tamil font, which is missing from lib/fonts/.");
        return faces.tamil;
      }
      // Latin: Helvetica when every character is in WinAnsi, otherwise the Devanagari Latin subset
      try { faces.latin.widthOfTextAtSize(text, 1); return faces.latin; } catch {
        if (faces.latinFallback) return faces.latinFallback;
        throw new Error(`The character(s) "${text}" are not supported by the built-in fonts.`);
      }
    },
    width(text, size) {
      return this.runs(text).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);
    },
    /**
     * Draws text starting at (x, y), optionally rotated. Each run continues along the baseline.
     */
    draw(page, text, { x, y, size, color, opacity, rotate = 0 }) {
      const rad = (rotate * Math.PI) / 180;
      let offset = 0;
      for (const r of this.runs(text)) {
        const rx = x + offset * Math.cos(rad);
        const ry = y + offset * Math.sin(rad);
        const opts = { x: rx, y: ry, size, font: r.font, color };
        if (opacity !== undefined) opts.opacity = opacity;
        if (rotate) opts.rotate = PDF_DEGREES(rotate);
        page.drawText(r.text, opts);
        offset += r.font.widthOfTextAtSize(r.text, size);
      }
    }
  };
}

// pdf-lib's degrees() helper, resolved lazily so this module loads before pdf-lib in tests
function PDF_DEGREES(d) { return window.PDFLib.degrees(d); }
export { scriptOf };
