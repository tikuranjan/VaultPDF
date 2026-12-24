// VaultPDF 1-Click Smart PII Auto-Redactor (100% offline via PDF.js text layer)
// Scans for Emails, Phones, Credit Cards, SSN, Indian PAN, and Aadhaar numbers.
//
// PDFs often split one value across several text items (one per font run or per
// drawing call). Matching each item alone misses those values, so each line is
// rebuilt as one string, matched, and every match is mapped back to the items it covers.

const PII_PATTERNS = [
  { label: "Email", re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { label: "PAN", re: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g },
  { label: "Aadhaar", re: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/g },
  { label: "SSN", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { label: "Card", re: /\b(?:\d[ -]*?){13,16}\b/g },
  { label: "Phone", re: /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,4}\)?[\s-]?)\d{3,4}[\s-]?\d{3,4}\b/g }
];

/** Converts one PDF.js text item into a normalized, top-left-origin box (padded). */
function itemBox(item, vp) {
  const [a, b, c, d, e, f] = item.transform;
  const fontH = Math.max(8, Math.hypot(c, d) || Math.hypot(a, b) || 12);
  const itemW = Math.max(12, item.width || String(item.str).length * fontH * 0.5);
  const [x1, y1] = vp.convertToViewportPoint(e, f);
  const [x2, y2] = vp.convertToViewportPoint(e + itemW, f + fontH);
  const pad = 0.003;
  return {
    x: Math.max(0, Math.min(x1, x2) / vp.width - pad),
    y: Math.max(0, Math.min(y1, y2) / vp.height - pad),
    w: Math.min(1, (Math.max(x1, x2) - Math.min(x1, x2)) / vp.width + pad * 2),
    h: Math.min(1, (Math.max(y1, y2) - Math.min(y1, y2)) / vp.height + pad * 2),
    fontH,
    baseline: f,
    x0: e,
    x1: e + itemW
  };
}

/**
 * Groups text items into lines (same baseline) and builds one string per line.
 * Adjacent items are joined without a space, so a value split across items still
 * reads as one value; items with a visible gap are separated by a space.
 * Returns [{ text, spans: [{ start, end, box }] }].
 */
function buildLines(entries, { spaceOnGap }) {
  const sorted = [...entries].sort((p, q) => q.baseline - p.baseline || p.x0 - q.x0);
  const lines = [];
  for (const entry of sorted) {
    const last = lines[lines.length - 1];
    const sameLine = last && Math.abs(last.baseline - entry.baseline) < entry.fontH * 0.5;
    if (!sameLine) {
      lines.push({ baseline: entry.baseline, items: [entry] });
    } else {
      last.items.push(entry);
    }
  }
  return lines.map((line) => {
    const items = line.items.sort((p, q) => p.x0 - q.x0);
    let text = "";
    const spans = [];
    let prevEnd = null;
    for (const it of items) {
      if (!it.str) continue;
      if (spaceOnGap && prevEnd !== null && it.x0 - prevEnd > it.fontH * 0.3) text += " ";
      const start = text.length;
      text += it.str;
      spans.push({ start, end: text.length, box: it });
      prevEnd = it.x1;
    }
    return { text, spans };
  });
}

export async function scanPageForPII(pdfJsDoc, pageNumber) {
  const page = await pdfJsDoc.getPage(pageNumber);
  try {
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const entries = [];
    for (const item of tc.items) {
      const str = String(item.str || "");
      if (!str.trim()) continue;
      entries.push({ ...itemBox(item, vp), str });
    }

    const found = new Map(); // item → box, so an item matched twice is reported once
    // Two views of each line: spaced (keeps word breaks) and tight (no separators, so a
    // value split by a wide gap still matches). Both are matched; results are merged.
    const lines = [
      ...buildLines(entries, { spaceOnGap: true }),
      ...buildLines(entries, { spaceOnGap: false })
    ];
    for (const line of lines) {
      for (const { re } of PII_PATTERNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(line.text)) !== null) {
          if (m[0].length === 0) { re.lastIndex++; continue; }
          const mStart = m.index;
          const mEnd = m.index + m[0].length;
          for (const span of line.spans) {
            if (span.end > mStart && span.start < mEnd) {
              found.set(span.box, span.box);
            }
          }
        }
      }
    }

    return [...found.values()].map(({ x, y, w, h }) => ({ x, y, w, h }));
  } finally {
    page.cleanup();
  }
}
