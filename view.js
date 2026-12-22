(async function () {
  const params = new URLSearchParams(window.location.search);
  const url = params.get("url");
  const statusEl = document.getElementById("status");
  const imgEl = document.getElementById("preview");

  if (!url) {
    statusEl.textContent = "No HEIC image URL provided.";
    return;
  }

  document.title = url.split("/").pop()?.split("?")[0] || "HEIC Viewer";

  try {
    const res = await browser.runtime.sendMessage({
      type: "DECODE_HEIC",
      url,
      fullRes: true,
    });
    if (!res || !res.ok || !res.blob) {
      throw new Error(res?.error || "Failed to decode image.");
    }
    imgEl.src = URL.createObjectURL(res.blob);
    imgEl.style.display = "block";
    statusEl.style.display = "none";
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  }
})();