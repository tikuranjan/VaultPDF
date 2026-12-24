// VaultPDF Local AcroForm Inspector, Filler & Flattener (100% offline via pdf-lib)

import { assertNotEncrypted } from "./pdfOps.js";
import { t as tr } from "./i18n.js";

export async function inspectPdfForm(pdfBytes, PDFLib) {
  if (!PDFLib) throw new Error(tr("m_pdf_lib_is_not_b928e7"));
  const u8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  assertNotEncrypted(u8);
  const { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup } = PDFLib;
  const doc = await PDFDocument.load(u8, { ignoreEncryption: true });
  const form = doc.getForm();
  const fields = form.getFields();

  return fields.map((f) => {
    const name = f.getName();
    if (f instanceof PDFTextField) {
      return { name, type: "text", value: f.getText() || "" };
    }
    if (f instanceof PDFCheckBox) {
      return { name, type: "checkbox", value: f.isChecked() };
    }
    if (f instanceof PDFDropdown) {
      return { name, type: "dropdown", options: f.getOptions(), value: f.getSelected()[0] || "" };
    }
    if (f instanceof PDFRadioGroup) {
      return { name, type: "radio", options: f.getOptions(), value: f.getSelected() || "" };
    }
    return { name, type: "other", value: "" };
  });
}

export async function fillPdfForm(pdfBytes, PDFLib, values, { flatten = false } = {}) {
  if (!PDFLib) throw new Error(tr("m_pdf_lib_is_not_b928e7"));
  const u8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  assertNotEncrypted(u8);
  const { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup } = PDFLib;
  const doc = await PDFDocument.load(u8, { ignoreEncryption: true });
  const form = doc.getForm();

  for (const [name, val] of Object.entries(values || {})) {
    let field;
    try { field = form.getField(name); } catch { continue; }
    if (field instanceof PDFTextField) {
      field.setText(String(val ?? ""));
    } else if (field instanceof PDFCheckBox) {
      if (val) field.check(); else field.uncheck();
    } else if (field instanceof PDFDropdown && val) {
      field.select(String(val));
    } else if (field instanceof PDFRadioGroup && val) {
      field.select(String(val));
    }
  }

  if (flatten) form.flatten();
  const outBytes = await doc.save();
  return new Blob([outBytes], { type: "application/pdf" });
}
