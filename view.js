(async function () {
  const params = new URLSearchParams(window.location.search);
  const url = params.get("url");

  const statusEl = document.getElementById("status");
  const statusText = document.getElementById("statusText");
  const spinner = document.getElementById("spinner");
  const imgEl = document.getElementById("preview");
  const filenameEl = document.getElementById("filename");
  const dimensionsEl = document.getElementById("dimensions");
  const zoomBtn = document.getElementById("zoomBtn");
  const downloadBtn = document.getElementById("downloadBtn");

  if (!url) {
    spinner.style.display = "none";
    statusText.textContent = "No HEIC image URL provided.";
    statusText.className = "error-text";
    filenameEl.textContent = "No Image";
    return;
  }

  const rawName = decodeURIComponent(url.split("/").pop()?.split("?")[0] || "image.heic");
  document.title = `${rawName} — HEIC Viewer`;
  filenameEl.textContent = rawName;
  filenameEl.title = rawName;

  let objectUrl = null;
  let isActualSize = false;

  function toggleZoom() {
    isActualSize = !isActualSize;
    imgEl.classList.toggle("actual-size", isActualSize);
    zoomBtn.textContent = isActualSize ? "1:1" : "Fit";
  }

  zoomBtn.addEventListener("click", toggleZoom);
  imgEl.addEventListener("click", toggleZoom);

  downloadBtn.addEventListener("click", () => {
    if (!objectUrl) return;
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = rawName.replace(/\.(heic|heif)$/i, "") + ".png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  try {
    const res = await browser.runtime.sendMessage({
      type: "DECODE_HEIC",
      url,
      fullRes: true,
    });

    if (!res || !res.ok || !res.blob) {
      throw new Error(res?.error || "Failed to decode HEIC image.");
    }

    objectUrl = URL.createObjectURL(res.blob);
    imgEl.onload = () => {
      dimensionsEl.textContent = `${imgEl.naturalWidth} × ${imgEl.naturalHeight} px • ${(res.blob.size / 1024).toFixed(0)} KB`;
      zoomBtn.disabled = false;
      downloadBtn.disabled = false;
    };

    imgEl.src = objectUrl;
    imgEl.style.display = "block";
    statusEl.style.display = "none";
  } catch (err) {
    spinner.style.display = "none";
    statusText.textContent = `Error: ${err.message}`;
    statusText.className = "error-text";
    dimensionsEl.textContent = "Decode failed";
  }
})();