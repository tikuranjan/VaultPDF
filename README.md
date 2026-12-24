# VaultPDF — Offline PDF & Image Privacy Toolkit (v2.0.10)

A local-first Chrome extension (Manifest V3). Files are processed in your browser. VaultPDF does not upload them, does not track you, and does not require an account.

## Install (unpacked)
1. Unzip this folder.
2. Open `chrome://extensions/` and enable **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.
4. Click the VaultPDF toolbar icon to open the Studio.

All libraries (pdf-lib, PDF.js, fflate, and the standard fonts) are bundled in `lib/`. No build step or download is needed.

## Tools
- **Merge, Split, Organize:** combine PDFs, extract page ranges, reorder, repeat, and rotate pages. Page annotations are removed and metadata is cleared.
- **Images → PDF:** combine PNG, JPG, or WebP files into one PDF. Images are re-encoded, which removes EXIF and GPS data.
- **Image KB:** compress an image to a target size in KB, with live before and after sizes.
- **Image converter and EXIF stripper:** re-encode images as PNG, JPG, or WebP with metadata removed.
- **PDF KB:** shrink a PDF to a target size or a preset. Pages are rendered as images, so text is no longer searchable (see the warning in the panel).
- **Edit Text:** add text and cover existing text with whiteout boxes. Whiteout is cosmetic: the covered text remains in the file and searchable. Use Redact to remove text permanently.
- **Redact & Sign:** redacted pages are rasterized at 200 DPI with solid black boxes, so the underlying text is removed. Because the whole page is rasterized, other text on that page also stops being searchable. PII auto-detection finds emails, phone numbers, card numbers, SSNs, PAN, and Aadhaar, and suggests boxes for them. Review the suggestions before saving.
- **Export and metadata:** export pages as PNG or JPG, and strip author, title, dates, and XMP metadata.

## Right-click menu
The **Open VaultPDF Studio** context menu item (on pages and images) opens the Studio in a new tab. It does not pass the clicked image into the Studio. Drop the image into the relevant tool instead.

## Network use
Free features make no network requests. The optional Pro license activation contacts api.polar.sh only when you enter a license key. See `docs/privacy.html`.

## Development
Tests for the PDF engines were run under Node 22 with pdf-lib, PDF.js, and @napi-rs/canvas. Run the Studio in Chrome for UI checks.
