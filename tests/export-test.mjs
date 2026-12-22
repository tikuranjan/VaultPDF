import * as PDFLib from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import * as fflate from "fflate";
import { createCanvas } from "@napi-rs/canvas";
globalThis.window = { PDFLib, fflate, requestAnimationFrame: (cb) => setTimeout(cb, 0), cancelAnimationFrame: (id) => clearTimeout(id) };
globalThis.OffscreenCanvas = class { constructor(w,h){this.c=createCanvas(w,h);this.width=w;this.height=h;} getContext(){return this.c.getContext("2d");} async convertToBlob({type,quality}){ const buf = type==="image/png"? this.c.toBuffer("image/png") : this.c.encodeSync("jpeg", Math.round((quality??0.9)*100)); return new Blob([buf],{type}); } };
const { pdfToImages, stripPdfMetadata } = await import("../src/engine/pdfExport.js");

const d = await PDFLib.PDFDocument.create();
d.setAuthor("Jane Secret"); d.setTitle("Bank statement"); d.setKeywords(["acct"]); d.setCreator("Word"); d.setProducer("Acme");
for (let i=1;i<=3;i++) d.addPage([300,400]).drawText(`PAGE ${i}`, {x:20,y:200,size:30});
const bytes = await d.save();

// 1. PDF -> ZIP of PNGs
const zip = await pdfToImages(bytes, pdfjsLib, { format:"png", dpi:72 });
const unz = fflate.unzipSync(new Uint8Array(await zip.arrayBuffer()));
console.log("zip entries:", Object.keys(unz).sort().join(", "));
const png = unz["page-1.png"] ?? unz["page-01.png"];
console.log("first png header ok:", png && png[0]===0x89 && png[1]===0x50);

// 2. JPG for pages 2 and 3 only
const some = await pdfToImages(bytes, pdfjsLib, { format:"jpg", dpi:150, pages:[1,2], zip:false });
console.log("jpg names:", some.map(f=>f.name).join(", "), "sizes ok:", some.every(f=>f.blob.size>0));

try { await pdfToImages(bytes, pdfjsLib, { dpi: 96 }); } catch(e){ console.log("bad dpi:", e.message); }
try { await pdfToImages(bytes, pdfjsLib, { pages:[7] }); } catch(e){ console.log("bad page:", e.message); }

// 3. Metadata strip
const clean = await stripPdfMetadata(bytes);
const cd = await PDFLib.PDFDocument.load(new Uint8Array(await clean.arrayBuffer()), { updateMetadata:false });
console.log("author:", JSON.stringify(cd.getAuthor()), "title:", JSON.stringify(cd.getTitle()), "creator:", JSON.stringify(cd.getCreator()), "producer:", JSON.stringify(cd.getProducer()), "keywords:", JSON.stringify(cd.getKeywords()));
console.log("pages still:", cd.getPageCount());
