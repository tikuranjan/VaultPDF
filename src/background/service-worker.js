// VaultPDF Background Service Worker (Manifest V3)
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "vaultpdf-open-image",
      title: "Open Image in VaultPDF (Strip EXIF / Compress)",
      contexts: ["image"]
    });
    chrome.contextMenus.create({
      id: "vaultpdf-open-studio",
      title: "Open VaultPDF Studio",
      contexts: ["page"]
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "vaultpdf-open-image" && info.srcUrl) {
    const url = chrome.runtime.getURL(
      `src/studio/studio.html?tool=compress&img=${encodeURIComponent(info.srcUrl)}`
    );
    chrome.tabs.create({ url });
  } else if (info.menuItemId === "vaultpdf-open-studio") {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/studio/studio.html") });
  }
});
