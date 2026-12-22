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
