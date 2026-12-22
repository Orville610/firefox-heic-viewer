document.getElementById("openForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("urlInput");
  const url = input.value.trim();
  if (!url) return;

  const viewerUrl = browser.runtime.getURL(
    `viewer.html?url=${encodeURIComponent(url)}`
  );
  browser.tabs.create({ url: viewerUrl });
  window.close();
});