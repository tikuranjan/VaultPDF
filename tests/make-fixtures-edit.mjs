import * as PDFLib from "pdf-lib";
import { mkdirSync } from "fs";
mkdirSync(new URL("./fx/", import.meta.url), { recursive: true });
import { writeFileSync } from "fs";
const { StandardFonts } = PDFLib;
// Normal two-page PDF with distinct markers
{ const d = await PDFLib.PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  d.addPage([400,300]).drawText("PAGE ONE BASE", {x:40,y:240,size:18,font:f});
  d.addPage([400,300]).drawText("PAGE TWO BASE", {x:40,y:240,size:18,font:f});
  writeFileSync(new URL("./fx/", import.meta.url).pathname + "normal.pdf", await d.save()); }
// Rotated page (90 degrees) with a marker at the visible top-left
{ const d = await PDFLib.PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([400,300]); p.setRotation(PDFLib.degrees(90));
  p.drawText("ROTATED BASE", {x:40,y:240,size:18,font:f});
  writeFileSync(new URL("./fx/", import.meta.url).pathname + "rotated.pdf", await d.save()); }
// Cropped and offset page
{ const d = await PDFLib.PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([400,300]); p.setMediaBox(-40,-20,400,300); p.setCropBox(-30,-10,300,200);
  p.drawText("CROPPED BASE", {x:20,y:150,size:18,font:f});
  writeFileSync(new URL("./fx/", import.meta.url).pathname + "cropped.pdf", await d.save()); }
console.log("fixtures written");
