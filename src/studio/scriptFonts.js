// Loads fontkit, its runtime, and the Indic fonts only when text needs them (keeps the Studio light).
const SCRIPT_CHARS = /[\u0900-\u097F\uA8E0-\uA8FF\u0B80-\u0BFF]/;

let loaded = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src.split("/").pop()}. Re-download the VaultPDF folder.`));
    document.head.appendChild(s);
  });
}

async function fetchBytes(path) {
  const res = await fetch(new URL(path, import.meta.url));
  if (!res.ok) throw new Error(`Missing ${path.split("/").pop()} in lib/fonts/. Re-download the VaultPDF folder.`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Returns { fonts } for stampPdf, or {} when the text is Latin only. */
export async function fontsFor(text) {
  if (!SCRIPT_CHARS.test(text)) return {};
  if (!loaded) {
    loaded = (async () => {
      if (!window.fontkit) {
        await loadScript(new URL("../../lib/regenerator-runtime.js", import.meta.url).href);
        await loadScript(new URL("../../lib/fontkit.min.js", import.meta.url).href);
      }
      const [deva, devaLatin, tamil] = await Promise.all([
        fetchBytes("../../lib/fonts/NotoSansDevanagari-deva.woff"),
        fetchBytes("../../lib/fonts/NotoSansDevanagari-latin.woff"),
        fetchBytes("../../lib/fonts/NotoSansTamil-tamil.woff")
      ]);
      return { deva, devaLatin, tamil };
    })().catch((err) => { loaded = null; throw err; });
  }
  return { fonts: await loaded };
}
