const MAX_CACHE = 20;
const cache = new Map();
const inFlight = new Map();

function isHeicUrl(url) {
  return /\.(heic|heif)(\?|#|$)/i.test(url);
}

function isHeicBuffer(buffer) {
  if (!buffer || buffer.byteLength < 12) return false;
  const view = new Uint8Array(buffer, 0, 12);
  const ftyp = String.fromCharCode(view[4], view[5], view[6], view[7]);
  if (ftyp !== "ftyp") return false;
  const brand = String.fromCharCode(view[8], view[9], view[10], view[11]).toLowerCase();
  return ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heif", "heim", "heis"].includes(brand);
}

function setCache(key, blob) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, blob);
  if (cache.size > MAX_CACHE) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}

async function decodeHeicToBlob(buffer, maxDim = 0) {
  const decoder = new libheif.HeifDecoder();
  const data = decoder.decode(new Uint8Array(buffer));
  if (!data || !data.length) {
    throw new Error("No HEIC image frames found.");
  }

  const image = data[0];
  const width = image.get_width();
  const height = image.get_height();

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = width;
  srcCanvas.height = height;
  const srcCtx = srcCanvas.getContext("2d");
  const imageData = srcCtx.createImageData(width, height);

  await new Promise((resolve, reject) => {
    image.display(imageData, (displayData) => {
      if (!displayData) return reject(new Error("HEIC decode failed."));
      resolve();
    });
  });

  srcCtx.putImageData(imageData, 0, 0);

  let targetCanvas = srcCanvas;
  if (maxDim > 0 && (width > maxDim || height > maxDim)) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    const dstCanvas = document.createElement("canvas");
    dstCanvas.width = Math.round(width * ratio);
    dstCanvas.height = Math.round(height * ratio);
    dstCanvas.getContext("2d").drawImage(srcCanvas, 0, 0, dstCanvas.width, dstCanvas.height);
    targetCanvas = dstCanvas;
    srcCanvas.width = 0;
    srcCanvas.height = 0;
  }

  const blob = await new Promise((resolve) =>
    targetCanvas.toBlob(resolve, maxDim > 0 ? "image/webp" : "image/png", 0.9)
  );

  targetCanvas.width = 0;
  targetCanvas.height = 0;

  if (!blob) throw new Error("Failed to encode image.");
  return blob;
}

async function fetchAndDecode(url, maxDim = 0) {
  const cacheKey = `${url}|${maxDim}`;
  if (cache.has(cacheKey)) {
    const blob = cache.get(cacheKey);
    setCache(cacheKey, blob);
    return blob;
  }
  if (inFlight.has(cacheKey)) return inFlight.get(cacheKey);

  const task = (async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();

    if (!isHeicBuffer(buffer)) {
      return null;
    }

    const blob = await decodeHeicToBlob(buffer, maxDim);
    setCache(cacheKey, blob);
    return blob;
  })();

  inFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlight.delete(cacheKey);
  }
}

browser.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.type !== "main_frame") return {};
    if (!isHeicUrl(details.url)) return {};
    if (details.url.startsWith(browser.runtime.getURL(""))) return {};

    const viewerUrl = browser.runtime.getURL(
      `viewer.html?url=${encodeURIComponent(details.url)}`
    );
    return { redirectUrl: viewerUrl };
  },
  { urls: ["<all_urls>"] },
  ["blocking"]
);

browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "DECODE_HEIC" && msg.url) {
    const maxDim = msg.fullRes ? 0 : 1280;
    fetchAndDecode(msg.url, maxDim)
      .then((blob) => {
        if (!blob) return sendResponse({ ok: false, skipped: true });
        sendResponse({ ok: true, blob });
      })
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});