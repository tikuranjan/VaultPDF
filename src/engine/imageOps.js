// VaultPDF Local Image Engine — EXIF Strip, Format Convert & Exact Target-KB Compression

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function loadBitmap(fileOrBlob) {
  return await createImageBitmap(fileOrBlob);
}

/**
 * Re-encodes an image onto a fresh Canvas.
 * Because Canvas only draws pixel data, ALL EXIF, GPS, camera model, and XMP metadata are stripped.
 */
export async function convertAndStripExif(file, { format = "image/jpeg", quality = 0.9, maxDim = 0 } = {}) {
  const bmp = await loadBitmap(file);
  let w = bmp.width;
  let h = bmp.height;
  if (maxDim > 0 && Math.max(w, h) > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // White background for JPEG so transparent PNGs don't turn black
  if (format === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, format, quality));
  if (!blob) throw new Error("This image is too large for the browser to encode. Try a smaller image.");
  return { blob, width: w, height: h };
}

/**
 * Exact target-size compression, per the VaultPDF blueprint (section 5.2):
 *  1. Binary search on encoder quality: low = 0.20, high = 0.92, scale = 1.0.
 *  2. Six iterations. Each encodes at mid = (low + high) / 2. A blob that fits
 *     the target is kept and low = mid (keep the clearest passing result).
 *     Otherwise high = mid.
 *  3. If no quality fits at the current scale (and the 0.30 probe also
 *     exceeds the target), shrink dimensions by 15% (scale *= 0.85) and repeat.
 *  4. PNG ignores quality, so for PNG only the scale-down step applies.
 * Returns { targetMet }. If the target cannot be met even at the smallest size,
 * the smallest result is returned with targetMet: false so the UI can warn.
 */
export async function compressToTargetKB(file, targetKB, format = "image/jpeg") {
  const targetBytes = Math.max(10, Number(targetKB) || 200) * 1024;
  const bmp = await loadBitmap(file);
  const MIN_DIM = 32;

  const renderAt = (sc, q) => {
    const w = Math.max(MIN_DIM, Math.round(bmp.width * sc));
    const h = Math.max(MIN_DIM, Math.round(bmp.height * sc));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (format === "image/jpeg") {
      ctx.fillStyle = "#ffffff"; // avoid black backgrounds for transparent PNGs
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(bmp, 0, 0, w, h);
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => {
        if (!blob) reject(new Error("This image is too large for the browser to encode. Try a smaller image."));
        else resolve({ blob, width: w, height: h });
      }, format, q)
    );
  };

  try {
    let scale = 1.0;
    let smallest = null;

    while (true) {
      let candidate = null;

      if (format === "image/png") {
        // PNG has no quality knob: a single render at this scale is the only option
        const res = await renderAt(scale, 1);
        if (res.blob.size <= targetBytes) candidate = res;
        smallest = res;
      } else {
        let low = 0.20;
        let high = 0.92;
        for (let i = 0; i < 6; i++) {
          const mid = (low + high) / 2;
          const res = await renderAt(scale, mid);
          if (res.blob.size <= targetBytes) {
            candidate = res;
            low = mid;
          } else {
            high = mid;
          }
        }
        // Spec step 3: probe the 0.30 floor directly before giving up at this scale
        if (!candidate) {
          const floor = await renderAt(scale, 0.30);
          if (floor.blob.size <= targetBytes) candidate = floor;
        }
        if (!candidate) {
          const lowest = await renderAt(scale, 0.20);
          if (!smallest || lowest.blob.size < smallest.blob.size) smallest = lowest;
        }
      }

      if (candidate) {
        return {
          blob: candidate.blob,
          width: candidate.width,
          height: candidate.height,
          originalBytes: file.size,
          finalBytes: candidate.blob.size,
          targetMet: true
        };
      }

      const nextW = Math.round(bmp.width * scale * 0.85);
      const nextH = Math.round(bmp.height * scale * 0.85);
      if (nextW < MIN_DIM || nextH < MIN_DIM) break;
      scale *= 0.85;
    }

    return {
      blob: smallest.blob,
      width: smallest.width,
      height: smallest.height,
      originalBytes: file.size,
      finalBytes: smallest.blob.size,
      targetMet: false
    };
  } finally {
    bmp.close();
  }
}
