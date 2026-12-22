const MAX_CACHE = 20;
const MAX_NON_HEIC_CACHE = 100;
const MAX_CONCURRENT = 2;

const cache = new Map();
const nonHeicCache = new Set();
const inFlight = new Map();

let cachedDecoderInstance = null;
let activeDecodes = 0;
const decodeQueue = [];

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
    cache.delete(cache.keys().next().value);
  }
}

function markNonHeic(url) {
  if (nonHeicCache.size >= MAX_NON_HEIC_CACHE) {
    nonHeicCache.delete(nonHeicCache.values().next().value);
  }
  nonHeicCache.add(url);
}

function runWithConcurrency(taskFn) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      activeDecodes++;
      try {
        resolve(await taskFn());
      } catch (err) {
        reject(err);
      } finally {
        activeDecodes--;
        if (decodeQueue.length > 0) {
          decodeQueue.shift()();
        }
      }
    };

    if (activeDecodes < MAX_CONCURRENT) {
      run();
    } else {
      decodeQueue.push(run);
    }
  });
}

async function getHeifDecoder() {
  if (cachedDecoderInstance) return cachedDecoderInstance;

  let mod = typeof libheif !== "undefined" ? libheif : self.libheif;
  if (typeof mod === "function" && !mod.prototype?.decode) {
    mod = await mod();
  }

  if (mod && typeof mod.HeifDecoder === "function") {
    cachedDecoderInstance = new mod.HeifDecoder();
  } else if (typeof HeifDecoder === "function") {
    cachedDecoderInstance = new HeifDecoder();
  } else {
    throw new Error(
      `HeifDecoder not found (typeof libheif = ${typeof libheif}, keys = ${
        mod ? Object.keys(mod).slice(0, 8).join(",") : "none"
      })`
    );
  }

  return cachedDecoderInstance;
}

async function decodeHeicToBlob(buffer, maxDim = 0) {
  const decoder = await getHeifDecoder();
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
    targetCanvas.toBlob(resolve, maxDim > 0 ? "image/webp" : "image/png", 0.88)
  );

  targetCanvas.width = 0;
  targetCanvas.height = 0;

  if (!blob) throw new Error("Failed to encode image.");
  return blob;
}

async function fetchAndDecode(url, maxDim = 0) {
  if (nonHeicCache.has(url)) return null;

  const cacheKey = `${url}|${maxDim}`;
  if (cache.has(cacheKey)) {
    const blob = cache.get(cacheKey);
    setCache(cacheKey, blob);
    return blob;
  }
  if (inFlight.has(cacheKey)) return inFlight.get(cacheKey);

  const task = runWithConcurrency(async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();

    if (!isHeicBuffer(buffer)) {
      markNonHeic(url);
      return null;
    }

    const blob = await decodeHeicToBlob(buffer, maxDim);
    setCache(cacheKey, blob);
    return blob;
  });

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

// Menu klik kanan pada gambar/link: "Open in HEIC Viewer"
browser.runtime.onInstalled.addListener(() => {
  browser.contextMenus.create({
    id: "open-heic-viewer",
    title: "Open in HEIC Viewer",
    contexts: ["image", "link"],
  });
});

browser.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "open-heic-viewer") return;

  let targetUrl = info.srcUrl || info.linkUrl;

  if (tab && tab.id && (!targetUrl || targetUrl.startsWith("blob:"))) {
    try {
      const res = await browser.tabs.sendMessage(tab.id, {
        type: "GET_LAST_HEIC_URL",
      });
      if (res && res.url) {
        targetUrl = res.url;
      }
    } catch (_) {}
  }

  if (!targetUrl || targetUrl.startsWith("blob:")) return;

  const viewerUrl = browser.runtime.getURL(
    `viewer.html?url=${encodeURIComponent(targetUrl)}`
  );
  browser.tabs.create({ url: viewerUrl });
});