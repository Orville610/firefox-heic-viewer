const cache = new Map();
const inFlight = new Map();

function isHeicUrl(url) {
  return /\.(heic|heif)(\?|#|$)/i.test(url);
}

function isHeicContentType(headers) {
  if (!headers) return false;
  const ct = headers.find((h) => h.name.toLowerCase() === "content-type");
  if (!ct || !ct.value) return false;
  return /image\/(heic|heif)/i.test(ct.value);
}

async function decodeHeicToPngDataUrl(buffer) {
  const decoder = new libheif.HeifDecoder();
  const data = decoder.decode(new Uint8Array(buffer));
  if (!data || !data.length) {
    throw new Error("No HEIC image frames found.");
  }

  const image = data[0];
  const width = image.get_width();
  const height = image.get_height();

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const imageData = ctx.createImageData(width, height);

  await new Promise((resolve, reject) => {
    image.display(imageData, (displayData) => {
      if (!displayData) return reject(new Error("HEIC decode display failed."));
      resolve();
    });
  });

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL("image/png");
}

async function fetchAndDecode(url) {
  if (cache.has(url)) return cache.get(url);
  if (inFlight.has(url)) return inFlight.get(url);

  const task = (async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    const dataUrl = await decodeHeicToPngDataUrl(buffer);
    cache.set(url, dataUrl);
    return dataUrl;
  })();

  inFlight.set(url, task);
  try {
    return await task;
  } finally {
    inFlight.delete(url);
  }
}

// Intercept direct .heic/.heif link navigation and redirect to built-in viewer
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

// Detect HEIC/HEIF images without file extension via Content-Type header (e.g., TikTok CDN)
browser.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.type !== "image") return;
    if (!isHeicContentType(details.responseHeaders)) return;

    if (details.tabId >= 0) {
      browser.tabs
        .sendMessage(details.tabId, {
          type: "HEIC_IMAGE_DETECTED",
          url: details.url,
        })
        .catch(() => {});
    }
  },
  { urls: ["<all_urls>"] },
  ["responseHeaders"]
);

browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "DECODE_HEIC" && msg.url) {
    fetchAndDecode(msg.url)
      .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});