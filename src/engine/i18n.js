// VaultPDF 14-Language Localization & Local Storage Helper

export const LANGUAGES = {
  en: { label: "English", dir: "ltr", offline: "100% Offline · Zero Uploads", merge: "Merge PDF", split: "Split PDF", img2pdf: "Images → PDF", compress: "Image KB", pdfcompress: "PDF KB", organize: "Organize", redact: "Redact & Sign", edittext: "Edit Text", watermark: "Watermark", forms: "Forms", compare: "Compare", export: "Export & Meta", exif: "EXIF Strip", settings: "Privacy & Pro" },
  es: { label: "Español", dir: "ltr", offline: "100% Sin conexión · Cero subidas", merge: "Unir PDF", split: "Dividir PDF", img2pdf: "Imágenes → PDF", compress: "Imagen KB", pdfcompress: "PDF KB", organize: "Organizar", redact: "Censurar y Firmar", edittext: "Editar texto", watermark: "Marca de agua", forms: "Formularios", compare: "Comparar", export: "Exportar", exif: "Quitar EXIF", settings: "Privacidad y Pro" },
  fr: { label: "Français", dir: "ltr", offline: "100% Hors ligne · Zéro envoi", merge: "Fusionner PDF", split: "Diviser PDF", img2pdf: "Images → PDF", compress: "Image Ko", pdfcompress: "PDF Ko", organize: "Organiser", redact: "Caviarder et Signer", edittext: "Éditer texte", watermark: "Filigrane", forms: "Formulaires", compare: "Comparer", export: "Exporter", exif: "Suppr. EXIF", settings: "Confidentialité" },
  de: { label: "Deutsch", dir: "ltr", offline: "100% Offline · Keine Uploads", merge: "PDF verbinden", split: "PDF teilen", img2pdf: "Bilder → PDF", compress: "Bild KB", pdfcompress: "PDF KB", organize: "Sortieren", redact: "Schwärzen", edittext: "Text bearbeiten", watermark: "Wasserzeichen", forms: "Formulare", compare: "Vergleichen", export: "Exportieren", exif: "EXIF entfernen", settings: "Datenschutz" },
  pt: { label: "Português", dir: "ltr", offline: "100% Offline · Zero envios", merge: "Juntar PDF", split: "Dividir PDF", img2pdf: "Imagens → PDF", compress: "Imagem KB", pdfcompress: "PDF KB", organize: "Organizar", redact: "Ocultar e Assinar", edittext: "Editar texto", watermark: "Marca d'água", forms: "Formulários", compare: "Comparar", export: "Exportar", exif: "Limpar EXIF", settings: "Privacidade" },
  it: { label: "Italiano", dir: "ltr", offline: "100% Offline · Zero caricamenti", merge: "Unisci PDF", split: "Dividi PDF", img2pdf: "Immagini → PDF", compress: "Immagine KB", pdfcompress: "PDF KB", organize: "Organizza", redact: "Oscura e Firma", edittext: "Modifica testo", watermark: "Filigrana", forms: "Moduli", compare: "Confronta", export: "Esporta", exif: "Rimuovi EXIF", settings: "Privacy e Pro" },
  nl: { label: "Nederlands", dir: "ltr", offline: "100% Offline · Geen uploads", merge: "PDF samenvoegen", split: "PDF splitsen", img2pdf: "Foto → PDF", compress: "Foto KB", pdfcompress: "PDF KB", organize: "Ordenen", redact: "Zwart maken", edittext: "Tekst bewerken", watermark: "Watermerk", forms: "Formulieren", compare: "Vergelijken", export: "Exporteren", exif: "EXIF wissen", settings: "Privacy & Pro" },
  ru: { label: "Русский", dir: "ltr", offline: "100% Офлайн · Без загрузок", merge: "Объединить", split: "Разделить", img2pdf: "Фото → PDF", compress: "Сжать фото", pdfcompress: "Сжать PDF", organize: "Страницы", redact: "Скрыть и Подпись", edittext: "Текст", watermark: "Водяной знак", forms: "Формы", compare: "Сравнить", export: "Экспорт", exif: "Удалить EXIF", settings: "Приватность" },
  ja: { label: "日本語", dir: "ltr", offline: "100% オフライン・送信なし", merge: "PDF結合", split: "PDF分割", img2pdf: "画像→PDF", compress: "画像KB圧縮", pdfcompress: "PDF KB圧縮", organize: "ページ整理", redact: "黒塗り・署名", edittext: "テキスト編集", watermark: "透かし", forms: "フォーム", compare: "比較", export: "書き出し", exif: "EXIF削除", settings: "プライバシー" },
  ko: { label: "한국어", dir: "ltr", offline: "100% 오프라인 · 업로드 없음", merge: "PDF 병합", split: "PDF 분할", img2pdf: "이미지→PDF", compress: "이미지 KB", pdfcompress: "PDF KB", organize: "페이지 정리", redact: "마스킹/서명", edittext: "텍스트 편집", watermark: "워터마크", forms: "양식 채우기", compare: "비교", export: "내보내기", exif: "EXIF 제거", settings: "개인정보" },
  zh: { label: "简体中文", dir: "ltr", offline: "100% 离线 · 零上传", merge: "合并 PDF", split: "拆分 PDF", img2pdf: "图片转 PDF", compress: "图片定大小", pdfcompress: "PDF 定大小", organize: "整理页面", redact: "涂黑与签名", edittext: "编辑文本", watermark: "水印与页码", forms: "填写表单", compare: "对比 PDF", export: "导出与清理", exif: "清除 EXIF", settings: "隐私与专业版" },
  hi: { label: "हिन्दी", dir: "ltr", offline: "100% ऑफ़लाइन · कोई अपलोड नहीं", merge: "PDF जोड़ें", split: "PDF विभाजित", img2pdf: "छवि → PDF", compress: "छवि KB", pdfcompress: "PDF KB", organize: "पृष्ठ व्यवस्थित", redact: "छिपाएं और हस्ताक्षर", edittext: "टेक्स्ट संपादन", watermark: "वॉटरमार्क", forms: "फ़ॉर्म भरें", compare: "तुलना करें", export: "निर्यात", exif: "EXIF हटाएं", settings: "गोपनीयता" },
  ar: { label: "العربية", dir: "rtl", offline: "100% دون اتصال · بدون رفع", merge: "دمج PDF", split: "تقسيم PDF", img2pdf: "صور ← PDF", compress: "ضغط الصور", pdfcompress: "ضغط PDF", organize: "ترتيب الصفحات", redact: "طمس وتوقيع", edittext: "تعديل النص", watermark: "علامة مائية", forms: "النماذج", compare: "مقارنة", export: "تصدير", exif: "إزالة EXIF", settings: "الخصوصية" },
  tr: { label: "Türkçe", dir: "ltr", offline: "100% Çevrimdışı · Yükleme yok", merge: "PDF Birleştir", split: "PDF Böl", img2pdf: "Resim → PDF", compress: "Resim KB", pdfcompress: "PDF KB", organize: "Düzenle", redact: "Sansür & İmza", edittext: "Metin Düzenle", watermark: "Filigran", forms: "Formlar", compare: "Karşılaştır", export: "Dışa Aktar", exif: "EXIF Sil", settings: "Gizlilik" }
};

export async function storageGet(key, fallback = null) {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return res[key] ?? fallback;
    }
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export async function storageSet(key, value) {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {}
}

export function applyLanguage(langCode) {
  const dict = LANGUAGES[langCode] || LANGUAGES.en;
  document.documentElement.lang = langCode in LANGUAGES ? langCode : "en";
  document.documentElement.dir = dict.dir;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });
}
