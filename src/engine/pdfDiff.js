// VaultPDF Local Visual PDF Diff Engine (100% offline via PDF.js + Canvas)

export async function renderPageDiff(docA, docB, pageNum, canvasA, canvasB, canvasDiff, scale = 1.1) {
  const hasA = pageNum <= docA.numPages;
  const hasB = pageNum <= docB.numPages;

  async function renderTo(doc, canvas) {
    const page = await doc.getPage(pageNum);
    const vp = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.ceil(vp.width));
    canvas.height = Math.max(1, Math.ceil(vp.height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    page.cleanup();
    return ctx;
  }

  const ctxA = hasA ? await renderTo(docA, canvasA) : null;
  const ctxB = hasB ? await renderTo(docB, canvasB) : null;

  if (!hasA) { canvasA.width = canvasB.width; canvasA.height = canvasB.height; canvasA.getContext("2d").clearRect(0, 0, canvasA.width, canvasA.height); }
  if (!hasB) { canvasB.width = canvasA.width; canvasB.height = canvasA.height; canvasB.getContext("2d").clearRect(0, 0, canvasB.width, canvasB.height); }

  const w = Math.max(canvasA.width, canvasB.width);
  const h = Math.max(canvasA.height, canvasB.height);
  canvasDiff.width = w;
  canvasDiff.height = h;
  const dCtx = canvasDiff.getContext("2d");
  const outImg = dCtx.createImageData(w, h);
  const out = outImg.data;

  const dataA = ctxA ? ctxA.getImageData(0, 0, canvasA.width, canvasA.height).data : null;
  const dataB = ctxB ? ctxB.getImageData(0, 0, canvasB.width, canvasB.height).data : null;

  let diffPixels = 0;
  const totalPixels = w * h;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const oi = (y * w + x) * 4;
      const inA = dataA && x < canvasA.width && y < canvasA.height;
      const inB = dataB && x < canvasB.width && y < canvasB.height;
      const ai = inA ? (y * canvasA.width + x) * 4 : -1;
      const bi = inB ? (y * canvasB.width + x) * 4 : -1;

      const rA = inA ? dataA[ai] : 255, gA = inA ? dataA[ai + 1] : 255, bA = inA ? dataA[ai + 2] : 255;
      const rB = inB ? dataB[bi] : 255, gB = inB ? dataB[bi + 1] : 255, bB = inB ? dataB[bi + 2] : 255;
      const delta = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);

      if (delta > 35) {
        diffPixels++;
        const lumA = (rA + gA + bA) / 3;
        const lumB = (rB + gB + bB) / 3;
        if (lumB < lumA) {
          // Added/darker in B -> green
          out[oi] = 16; out[oi + 1] = 185; out[oi + 2] = 129; out[oi + 3] = 255;
        } else {
          // Removed/lighter in B -> red
          out[oi] = 244; out[oi + 1] = 63; out[oi + 2] = 94; out[oi + 3] = 255;
        }
      } else {
        // Unchanged -> dimmed grayscale
        const gray = Math.round((rB * 0.3 + gB * 0.59 + bB * 0.11) * 0.35 + 165);
        out[oi] = gray; out[oi + 1] = gray; out[oi + 2] = gray; out[oi + 3] = 255;
      }
    }
  }

  dCtx.putImageData(outImg, 0, 0);
  const diffPct = totalPixels ? ((diffPixels / totalPixels) * 100).toFixed(2) : "0.00";
  return { diffPixels, totalPixels, diffPct };
}
