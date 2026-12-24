import { LANGUAGES, applyLanguage, storageGet, storageSet } from "../engine/i18n.js";

storageGet("vaultpdf_theme", "dark").then((t) => {
  document.body.classList.toggle("light", t === "light");
});

const langSelect = document.getElementById("popup-lang");
if (langSelect) {
  Object.entries(LANGUAGES).forEach(([code, info]) => {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = info.label;
    langSelect.appendChild(opt);
  });
  storageGet("vaultpdf_lang", "en").then((saved) => {
    langSelect.value = saved in LANGUAGES ? saved : "en";
    applyLanguage(langSelect.value);
  });
  langSelect.addEventListener("change", () => {
    applyLanguage(langSelect.value);
    storageSet("vaultpdf_lang", langSelect.value);
  });
}

document.querySelectorAll(".tile").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tool = btn.getAttribute("data-tool");
    chrome.tabs.create({
      url: chrome.runtime.getURL(`src/studio/studio.html?tool=${encodeURIComponent(tool)}`)
    });
    window.close();
  });
});

document.getElementById("open-studio").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/studio/studio.html") });
  window.close();
});
