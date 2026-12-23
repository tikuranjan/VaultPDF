// VaultPDF Background Service Worker (Manifest V3)
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "vaultpdf-open-studio",
      title: "Open VaultPDF Studio",
      contexts: ["page", "image"]
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "vaultpdf-open-studio") {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/studio/studio.html") });
  }
});
