import { createRequire } from "module";
import * as PDFLib from "pdf-lib";
import { readFileSync } from "fs";
// pdfOps.js reads the global window.PDFLib, as it does in the extension page
globalThis.window = { PDFLib };
const { mergePdfs, splitPdf, parsePageRanges } = await import("../src/engine/pdfOps.js");

// Build two PDFs: 2 pages and 3 pages
async function make(n, tag) {
  const d = await PDFLib.PDFDocument.create();
  for (let i = 1; i <= n; i++) d.addPage([300, 300]).drawText(`${tag}-${i}`, { x: 20, y: 150, size: 20 });
  return new Blob([await d.save()], { type: "application/pdf" });
}
const a = await make(2, "A"), b = await make(3, "B");

const merged = await mergePdfs([a, b], { stripMetadata: true });
const mDoc = await PDFLib.PDFDocument.load(new Uint8Array(await merged.arrayBuffer()));
console.log("merged pages:", mDoc.getPageCount(), "expected 5");

const s = await splitPdf(merged, "2-4, 9");
console.log("split pageCount:", s.pageCount, "of", s.totalPages, "(expected 3 of 5)");
const sDoc = await PDFLib.PDFDocument.load(new Uint8Array(await s.blob.arrayBuffer()));
console.log("split output pages:", sDoc.getPageCount());
console.log("ranges '1-3, 5':", parsePageRanges("1-3, 5", 5), "expected [0,1,2,4]");
console.log("ranges '4-2':", parsePageRanges("4-2", 5), "(note: reversed range)");

// Encrypted/password PDF: does ignoreEncryption load it?
const enc = await PDFLib.PDFDocument.create(); enc.addPage(); 
