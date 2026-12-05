document.getElementById("openApp").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("pages/app.html") });
});

document.getElementById("openReqs").addEventListener("click", () => {
  chrome.tabs.create({
    url: chrome.runtime.getURL("pages/app.html") + "#checklist",
  });
});
