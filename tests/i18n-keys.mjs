// Checks the translation keys: every key used in the code exists in English, every English key is used,
// and no language contains a key that English does not have.
import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";
import { fileURLToPath } from "url";
const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const { MESSAGES, LANGUAGES } = await import(join(ROOT, "src/engine/i18n.js"));
const walk = (d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(join(ROOT, "src")).filter(f => /\.(js|html)$/.test(f) && !f.endsWith("i18n.js"));
const used = new Set(), hits = [];
for (const f of files) {
  const s = readFileSync(f, "utf8");
  for (const m of s.matchAll(/\btr?\("(m_[a-z0-9_]+)"/g)) used.add(m[1]);
  for (const m of s.matchAll(/data-i18n(?:-[a-z-]+)?="(m_[a-z0-9_]+)"/g)) used.add(m[1]);
}
let fail = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
const en = MESSAGES.en;
const missing = [...used].filter(k => !(k in en));
ok(missing.length === 0, `every key used in the code exists in English (${used.size} used)${missing.length ? ": " + missing.slice(0,5).join(", ") : ""}`);
const dead = Object.keys(en).filter(k => !used.has(k));
ok(dead.length === 0, `every English key is used${dead.length ? " (unused: " + dead.slice(0,5).join(", ") + ")" : ""}`);
for (const [lang, dict] of Object.entries(MESSAGES)) {
  if (lang === "en") continue;
  const stray = Object.keys(dict).filter(k => !(k in en));
  ok(stray.length === 0, `${lang}: no key that English does not have${stray.length ? " (" + stray.slice(0,3).join(", ") + ")" : ""}`);
}
ok(Object.keys(LANGUAGES).length === 15, "15 languages are declared");
const untranslated = Object.fromEntries(Object.keys(LANGUAGES).filter(l => l !== "en").map(l => [l, Object.keys(en).length - Object.keys(MESSAGES[l] || {}).length]));
console.log("untranslated keys per language (fall back to English):", JSON.stringify(untranslated));
console.log(fail ? `${fail} failed` : "all key checks passed");
process.exit(fail ? 1 : 0);
