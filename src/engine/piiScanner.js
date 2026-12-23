// VaultPDF 1-Click Smart PII Auto-Redactor (100% offline via PDF.js text layer)
// Scans for Emails, Phones, Credit Cards, SSN, Indian PAN, and Aadhaar numbers.

const PII_PATTERNS = [
  { label: "Email", re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { label: "PAN", re: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g },
  { label: "Aadhaar", re: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/g },
  { label: "SSN", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { label: "Card", re: /\b(?:\d[ -]*?){13,16}\b/g },
  { label: "Phone", re: /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,4}\)?[\s-]?)\d{3,4}[\s-]?\d{3,4}\b/g }
];

export async function scanPageForPII(pdfJsDoc, pageNumber) {
  const page = await pdfJsDoc.getPage(pageNumber);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const boxes = [];

  for (const item of tc.items) {
    const str = String(item.str || "");
    if (!str.trim()) continue;
    const matched = PII_PATTERNS.some((p) => {
      p.re.lastIndex = 0;
      return p.re.test(str);
    });
    if (!matched) continue;

    // Convert PDF text item transform into viewport (top-left origin) coords
    const tx = pdfJsDoc._transport ? null : null;
    const [a, b, c, d, e, f] = item.transform;
    const fontH = Math.max(8, Math.hypot(c, d) || Math.hypot(a, b) || 12);
    const itemW = Math.max(12, item.width || str.length * fontH * 0.5);
    const [x1, y1] = vp.convertToViewportPoint(e, f);
    const [x2, y2] = vp.convertToViewportPoint(e + itemW, f + fontH);

    const minX = Math.min(x1, x2) / vp.width;
    const maxX = Math.max(x1, x2) / vp.width;
    const minY = Math.min(y1, y2) / vp.height;
    const maxY = Math.max(y1, y2) / vp.height;

    const pad = 0.003;
    boxes.push({
      x: Math.max(0, minX - pad),
      y: Math.max(0, minY - pad),
      w: Math.min(1, maxX - minX + pad * 2),
      h: Math.min(1, maxY - minY + pad * 2)
    });
  }

  page.cleanup();
  return boxes;
}
