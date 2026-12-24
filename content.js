const processedEls = new WeakSet();
let pendingImgs = new WeakMap();
let lastRightClickUrl = null;
let isInlinePreviewEnabled = true;
let mutationObserver = null;

function isHeicUrl(url) {
  return /\.(heic|heif)(\?|#|$)/i.test(url);
}

async function replaceImg(img, sourceUrl) {
  if (!isInlinePreviewEnabled) return;
  if (!img || !sourceUrl || processedEls.has(img)) return;
  if (sourceUrl.startsWith("data:") || sourceUrl.startsWith("blob:")) return;

  processedEls.add(img);

  try {
    const res = await browser.runtime.sendMessage({
      type: "DECODE_HEIC",
      url: sourceUrl,
      fullRes: false,
    });

    if (!isInlinePreviewEnabled) {
      processedEls.delete(img);
      return;
    }

    if (res && res.ok && res.blob) {
      const objectUrl = URL.createObjectURL(res.blob);
      img.dataset.heicOriginalUrl = sourceUrl;
      img.removeAttribute("srcset");
      img.src = objectUrl;
    } else if (!res || !res.skipped) {
      processedEls.delete(img);
    }
  } catch (err) {
    processedEls.delete(img);
    console.warn("[HEIC Viewer] replaceImg error:", sourceUrl, err);
  }
}

async function replaceBgImage(el, sourceUrl) {
  if (!isInlinePreviewEnabled) return;
  if (!el || !sourceUrl || processedEls.has(el)) return;
  if (sourceUrl.startsWith("data:") || sourceUrl.startsWith("blob:")) return;

  processedEls.add(el);

  try {
    const res = await browser.runtime.sendMessage({
      type: "DECODE_HEIC",
      url: sourceUrl,
      fullRes: false,
    });

    if (!isInlinePreviewEnabled) {
      processedEls.delete(el);
      return;
    }

    if (res && res.ok && res.blob) {
      const objectUrl = URL.createObjectURL(res.blob);
      el.dataset.heicOriginalUrl = sourceUrl;
      el.style.backgroundImage = `url("${objectUrl}")`;
    } else if (!res || !res.skipped) {
      processedEls.delete(el);
    }
  } catch (err) {
    processedEls.delete(el);
    console.warn("[HEIC Viewer] replaceBgImage error:", sourceUrl, err);
  }
}

const observer = new IntersectionObserver(
  (entries) => {
    if (!isInlinePreviewEnabled) return;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const img = entry.target;
      const url = pendingImgs.get(img);
      observer.unobserve(img);
      if (url) {
        pendingImgs.delete(img);
        replaceImg(img, url);
      }
    }
  },
  { rootMargin: "200px" }
);

function queueImg(img, sourceUrl) {
  if (!isInlinePreviewEnabled) return;
  if (!img || !sourceUrl || processedEls.has(img)) return;
  if (sourceUrl.startsWith("data:") || sourceUrl.startsWith("blob:")) return;
  if (pendingImgs.has(img)) return;
  pendingImgs.set(img, sourceUrl);
  observer.observe(img);
}

// Tangkap gambar yang gagal dimuat Firefox (termasuk CDN TikTok tanpa ekstensi .heic)
document.addEventListener(
  "error",
  (event) => {
    if (!isInlinePreviewEnabled) return;
    const img = event.target;
    if (!img || img.tagName !== "IMG") return;
    const candidate = img.currentSrc || img.src;
    if (candidate) queueImg(img, candidate);
  },
  true
);

// Simpan URL asli saat pengguna klik kanan pada gambar hasil decode inline
document.addEventListener(
  "contextmenu",
  (event) => {
    const target = event.target?.closest?.("[data-heic-original-url]");
    lastRightClickUrl = target ? target.dataset.heicOriginalUrl : null;
  },
  true
);

browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "GET_LAST_HEIC_URL") {
    return Promise.resolve({ url: lastRightClickUrl });
  }
});

function scanPage(root = document) {
  if (!isInlinePreviewEnabled) return;

  const imgs = root.querySelectorAll("img");
  for (const img of imgs) {
    if (processedEls.has(img)) continue;
    const candidate = img.currentSrc || img.src;
    if (!candidate) continue;

    if (isHeicUrl(candidate) || (img.complete && img.naturalWidth === 0)) {
      queueImg(img, candidate);
    }
  }

  const bgNodes = root.querySelectorAll('[style*="heic" i], [style*="heif" i]');
  for (const el of bgNodes) {
    if (processedEls.has(el)) continue;
    const bg = getComputedStyle(el).backgroundImage;
    const match = bg && bg.match(/url\(["']?([^"')]+)["']?\)/i);
    if (match && match[1] && isHeicUrl(match[1])) {
      replaceBgImage(el, match[1]);
    }
  }
}

function startObservers() {
  if (!isInlinePreviewEnabled) return;
  scanPage();

  if (!mutationObserver) {
    mutationObserver = new MutationObserver((mutations) => {
      if (!isInlinePreviewEnabled) return;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.tagName === "IMG") {
            const candidate = node.currentSrc || node.src;
            if (candidate && (isHeicUrl(candidate) || (node.complete && node.naturalWidth === 0))) {
              queueImg(node, candidate);
            }
          } else if (node.querySelectorAll) {
            scanPage(node);
          }
        }
      }
    });
    mutationObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }
}

function stopObservers() {
  observer.disconnect();
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
  }
  pendingImgs = new WeakMap();
}

// 1. Cek status awal saat halaman dimuat
(async () => {
  try {
    const res = await browser.storage.local.get({ enabled: true });
    isInlinePreviewEnabled = res.enabled;
  } catch (_) {
    isInlinePreviewEnabled = true;
  }

  if (isInlinePreviewEnabled) {
    startObservers();
    setTimeout(() => scanPage(), 1500);
    setTimeout(() => scanPage(), 3500);
  }
})();

// 2. Dengarkan perubahan toggle dari popup secara real-time
browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.enabled) return;

  isInlinePreviewEnabled = changes.enabled.newValue;

  if (isInlinePreviewEnabled) {
    pendingImgs = new WeakMap();
    startObservers();
  } else {
    stopObservers();
  }
});