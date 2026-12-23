// VaultPDF Studio — Merge panel
// Files accumulate across picks, show page counts, and can be reordered or removed.
// Merge runs in order from top to bottom.

import { mergePdfs, isEncryptedFile } from "../engine/pdfOps.js";

export function initMergePanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-merge"), input: $("input-merge"), list: $("list-merge"),
    summary: $("merge-summary"), hint: $("merge-hint"), strip: $("merge-strip-meta"),
    btn: $("btn-merge"), clear: $("merge-clear")
  };
  if (!els.drop) return;

  const items = []; // { file, name, size, pages: number|null, error: string|null }
  let dragFrom = null;

  const isPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));

  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("dragover"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("dragover"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("dragover");
    addFiles(Array.from(e.dataTransfer?.files || []));
  });
  els.input.addEventListener("change", () => {
    const files = Array.from(els.input.files || []);
    els.input.value = ""; // allow picking the same file again
    addFiles(files);
  });

  async function addFiles(files) {
    const pdfs = files.filter(isPdf);
    const skipped = files.length - pdfs.length;
    for (const f of pdfs) {
      if (items.some((it) => it.name === f.name && it.size === f.size)) continue; // no duplicates
      const item = { file: f, name: f.name, size: f.size, pages: null, error: null };
      items.push(item);
      render();
      try {
        if (await isEncryptedFile(f)) {
          item.error = "Password-protected or encrypted. Unlock it first.";
        } else {
          item.pages = await countPages(f);
        }
      } catch {
        item.error = "Could not read this PDF.";
      }
      render();
    }
    if (skipped) setStatus("status-merge", `${skipped} file(s) skipped: not PDFs.`, true);
    render();
  }

  async function countPages(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return doc.getPageCount();
  }

  function usable() { return items.filter((it) => !it.error); }

  function move(from, to) {
    if (to < 0 || to >= items.length || from === to) return;
    const [it] = items.splice(from, 1);
    items.splice(to, 0, it);
    render();
  }
  function remove(i) { items.splice(i, 1); render(); }

  function btn(label, title, onClick, disabled = false) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "thumb-btn";
    b.textContent = label;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.disabled = disabled;
    b.addEventListener("click", onClick);
    return b;
  }

  function render() {
    els.list.innerHTML = "";
    items.forEach((it, i) => {
      const li = document.createElement("li");
      li.className = "merge-row" + (it.error ? " merge-row-error" : "");
      li.draggable = true;
      const left = document.createElement("span");
      left.className = "merge-name";
      left.textContent = `${i + 1}. ${it.name}`;
      const meta = document.createElement("span");
      meta.className = "merge-meta";
      meta.textContent = it.error ? it.error : `${it.pages ?? "…"} page${it.pages === 1 ? "" : "s"} · ${formatBytes(it.size)}`;
      const tools = document.createElement("span");
      tools.className = "merge-tools";
      tools.append(
        btn("↑", "Move up", () => move(i, i - 1), i === 0),
        btn("↓", "Move down", () => move(i, i + 1), i === items.length - 1),
        btn("✕", "Remove", () => remove(i))
      );
      li.append(left, meta, tools);
      li.addEventListener("dragstart", (e) => { dragFrom = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); });
      li.addEventListener("dragover", (e) => { e.preventDefault(); li.classList.add("drop-target"); });
      li.addEventListener("dragleave", () => li.classList.remove("drop-target"));
      li.addEventListener("drop", (e) => { e.preventDefault(); li.classList.remove("drop-target"); if (dragFrom !== null) move(dragFrom, i); dragFrom = null; });
      els.list.appendChild(li);
    });

    const ok = usable();
    const pages = ok.reduce((n, it) => n + (it.pages || 0), 0);
    const bytes = items.reduce((n, it) => n + it.size, 0);
    els.summary.textContent = items.length
      ? `${items.length} file(s) · ${pages} page(s) · ${formatBytes(bytes)}${items.length - ok.length ? ` · ${items.length - ok.length} unusable` : ""}`
      : "";
    els.clear.disabled = items.length === 0;

    // Say why Merge is disabled, instead of leaving a grey button
    let reason = "";
    if (items.length === 0) reason = "Add at least 2 PDFs to merge.";
    else if (ok.length < 2) reason = items.some((it) => it.error)
      ? "Only one readable PDF. Remove the unusable file, or add another."
      : "Add at least one more PDF to merge.";
    else if (items.some((it) => it.pages === null && !it.error)) reason = "Reading files…";
    els.hint.textContent = reason;
    els.btn.disabled = reason !== "" || ok.length < 2;
    const bad = items.filter((it) => it.error);
    if (!items.length) setStatus("status-merge", "");
    else if (bad.length) setStatus("status-merge", `${bad.map((it) => it.name).join(", ")}: ${bad[0].error} Remove it to merge the others.`, true);
    else if (!reason) setStatus("status-merge", `${ok.length} PDF(s) ready. Drag rows or use ↑ ↓ to set the order.`);
  }

  els.clear.addEventListener("click", () => { items.length = 0; render(); });

  els.btn.addEventListener("click", async () => {
    try {
      const files = usable().map((it) => it.file);
      setStatus("status-merge", "Merging PDFs locally…");
      els.btn.disabled = true;
      const blob = await mergePdfs(files, { stripMetadata: els.strip.checked });
      downloadBlob(blob, "vaultpdf-merged.pdf");
      const total = usable().reduce((n, it) => n + (it.pages || 0), 0);
      setStatus("status-merge", `Done! Merged ${files.length} PDFs into ${total} pages (${formatBytes(blob.size)}).`);
    } catch (err) {
      setStatus("status-merge", err.message, true);
    } finally {
      render();
    }
  });

  render();
}
