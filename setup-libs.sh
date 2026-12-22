#!/usr/bin/env bash
# Optional: the libraries are already bundled in lib/. This script only re-downloads
# the same pinned versions if lib/ is missing them.
set -e
mkdir -p lib
[ -f lib/pdf-lib.min.js ] || curl -fsSL "https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js" -o lib/pdf-lib.min.js
[ -f lib/pdf.min.mjs ] || curl -fsSL "https://unpkg.com/pdfjs-dist@4.4.168/build/pdf.min.mjs" -o lib/pdf.min.mjs
[ -f lib/pdf.worker.min.mjs ] || curl -fsSL "https://unpkg.com/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs" -o lib/pdf.worker.min.mjs
echo "Libraries present in lib/. Reload VaultPDF in chrome://extensions/."
