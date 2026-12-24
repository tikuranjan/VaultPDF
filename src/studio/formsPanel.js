// VaultPDF Studio — AcroForm Filler & Flattener panel
import { inspectPdfForm, fillPdfForm } from "../engine/pdfForms.js";
import { t as tr } from "../engine/i18n.js";

export function initFormsPanel({ setStatus, downloadBlob, formatBytes }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    drop: $("drop-forms"),
    input: $("input-forms"),
    info: $("info-forms"),
    list: $("forms-fields"),
    flatten: $("forms-flatten"),
    btn: $("btn-forms-save")
  };
  if (!els.drop) return;

  let file = null;
  let bytes = null;
  let fields = [];
  const isPdf = (f) => f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));

  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("dragover"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("dragover"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("dragover");
    const f = Array.from(e.dataTransfer?.files || []).find(isPdf);
    if (f) openFormPdf(f);
  });
  els.input.addEventListener("change", () => {
    const f = Array.from(els.input.files || []).find(isPdf);
    if (f) openFormPdf(f);
  });

  async function openFormPdf(f) {
    try {
      setStatus("status-forms", tr("m_inspecting_form_fields_locally_5140c5"));
      bytes = new Uint8Array(await f.arrayBuffer());
      fields = await inspectPdfForm(bytes, window.PDFLib);
      file = f;
      els.info.textContent = tr("m_selected_0_1_2_c4847e", [f.name, formatBytes(f.size), fields.length]);
      renderFields();
      els.btn.disabled = fields.length === 0;
      setStatus("status-forms", fields.length ? tr("m_fill_fields_below_and_bebf97") : tr("m_no_interactive_acroform_fields_4b2709"), !fields.length);
    } catch (err) {
      setStatus("status-forms", err.message, true);
    }
  }

  function renderFields() {
    els.list.textContent = "";
    fields.forEach((f, idx) => {
      const row = document.createElement("div");
      row.className = "form-row";
      const label = document.createElement("label");
      label.textContent = f.name;
      label.setAttribute("for", `form-field-${idx}`);

      let ctrl;
      if (f.type === "checkbox") {
        ctrl = document.createElement("input");
        ctrl.type = "checkbox";
        ctrl.checked = !!f.value;
      } else if (f.type === "dropdown" || f.type === "radio") {
        ctrl = document.createElement("select");
        ctrl.className = "input";
        const blank = document.createElement("option");
        blank.value = "";
        blank.textContent = tr("m_select_3fcf56");
        ctrl.appendChild(blank);
        (f.options || []).forEach((opt) => {
          const o = document.createElement("option");
          o.value = opt;
          o.textContent = opt;
          if (opt === f.value) o.selected = true;
          ctrl.appendChild(o);
        });
      } else {
        ctrl = document.createElement("input");
        ctrl.type = "text";
        ctrl.className = "input";
        ctrl.value = f.value || "";
      }
      ctrl.id = `form-field-${idx}`;
      ctrl.dataset.fieldName = f.name;
      ctrl.dataset.fieldType = f.type;
      row.append(label, ctrl);
      els.list.appendChild(row);
    });
  }

  els.btn.addEventListener("click", async () => {
    if (!file || !bytes) return;
    try {
      els.btn.disabled = true;
      setStatus("status-forms", tr("m_saving_filled_pdf_locally_d49291"));
      const values = {};
      els.list.querySelectorAll("[data-field-name]").forEach((el) => {
        const name = el.dataset.fieldName;
        values[name] = el.dataset.fieldType === "checkbox" ? el.checked : el.value;
      });
      const blob = await fillPdfForm(bytes, window.PDFLib, values, { flatten: els.flatten.checked });
      const baseName = file.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${baseName}-filled.pdf`);
      setStatus("status-forms", els.flatten.checked ? tr("m_done_saved_flattened_pdf_a7408d", [formatBytes(blob.size)]) : tr("m_done_saved_pdf_0_7e790d", [formatBytes(blob.size)]));
    } catch (err) {
      setStatus("status-forms", err.message, true);
    } finally {
      els.btn.disabled = !file;
    }
  });
}
