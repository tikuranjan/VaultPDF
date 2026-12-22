# VaultPDF — Offline PDF & Image Privacy Toolkit (v1.0 Starter)

100% local-first Chrome Extension (Manifest V3). Zero server uploads, zero tracking, zero accounts.

## Load Unpacked in Chrome (30 seconds)
1. Unzip this folder.
2. Open Chrome and go to `chrome://extensions/`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `vaultpdf` folder.
5. Click the **VaultPDF** toolbar icon to open the Studio!

## What Works Immediately Out of the Box
- **Images → PDF**: Combine PNG, JPG, or WebP files into a clean PDF 100% offline (zero external dependencies).
- **Exact Target-KB Image Compressor**: 6-step binary-search compressor to shrink any image under a target KB (e.g. `200 KB` for job/govt/visa portals) with live Before → After savings.
- **Format Converter & EXIF/GPS Stripper**: Re-encodes images via Canvas to PNG, JPG, or WebP, automatically stripping all EXIF/GPS camera metadata.
- **Right-Click Context Menu**: Right-click any web image → **Open in VaultPDF (Strip EXIF / Convert)**.

## Enable Full PDF Merge & Split (`pdf-lib`)
To keep this starter ZIP lightweight and zero-CDN, `pdf-lib.min.js` is loaded locally from `lib/pdf-lib.min.js`.
Run the included 1-line helper script (or download `pdf-lib.min.js` manually into `lib/`):

```bash
chmod +x setup-libs.sh && ./setup-libs.sh
```

Then click **Reload** on `chrome://extensions/` — **Merge PDF**, **Split PDF**, **Rotate**, and **Strip PDF Metadata** will immediately activate!
