const processed = new Set();
const pendingImgs = new WeakMap();
let lastRightClickUrl = null;

function isHeicUrl(url) {
  return /\.(heic|heif)(\?|#|$)/i.test(url);
}

async function replaceImg(img, sourceUrl) {
  if (!sourceUrl || processed.has(sourceUrl)) return;
  if (sourceUrl.startsWith("data:") || sourceUrl.startsWith("blob:")) return;
  processed.add(sourceUrl);

  try {
    const res = await browser.runtime.sendMessage({
      type: "DECODE_HEIC",
      url: sourceUrl,
      fullRes: false,
    });
    if (res && res.ok && res.blob) {
      const objectUrl = URL.createObjectURL(res.blob);
      img.dataset.heicOriginalUrl = sourceUrl;
      img.removeAttribute("srcset");
      img.src = objectUrl;
    }
  } catch (_) {}
}

async function replaceBgImage(el, sourceUrl) {
  if (!sourceUrl || processed.has(`bg|${sourceUrl}`)) return;
  if (sourceUrl.startsWith("data:") || sourceUrl.startsWith("blob:")) return;
  processed.add(`bg|${sourceUrl}`);

  try {
    const res = await browser.runtime.sendMessage({
      type: "DECODE_HEIC",
      url: sourceUrl,
      fullRes: false,
    });
    if (res && res.ok && res.blob) {
      const objectUrl = URL.createObjectURL(res.blob);
      el.dataset.heicOriginalUrl = sourceUrl;
      el.style.backgroundImage = `url("${objectUrl}")`;
    }
  } catch (_) {}
}

// Decode gambar hanya saat sudah dekat dengan layar (hemat CPU & RAM)
const observer = new IntersectionObserver(
  (entries) => {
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
  if (!sourceUrl || processed.has(sourceUrl)) return;
  if (sourceUrl.startsWith("data:") || sourceUrl.startsWith("blob:")) return;
  if (pendingImgs.has(img)) return;
  pendingImgs.set(img, sourceUrl);
  observer.observe(img);
}

// Tangkap gambar yang gagal dimuat Firefox (termasuk CDN tanpa ekstensi .heic)
document.addEventListener(
  "error",
  (event) => {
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
  const imgs = root.querySelectorAll("img");
  for (const img of imgs) {
    const candidate = img.currentSrc || img.src;
    if (!candidate) continue;

    if (isHeicUrl(candidate) || (img.complete && img.naturalWidth === 0)) {
      queueImg(img, candidate);
    }
  }

  const bgNodes = root.querySelectorAll('[style*="heic" i], [style*="heif" i]');
  for (const el of bgNodes) {
    const bg = getComputedStyle(el).backgroundImage;
    const match = bg && bg.match(/url\(["']?([^"')]+)["']?\)/i);
    if (match && match[1] && isHeicUrl(match[1])) {
      replaceBgImage(el, match[1]);
    }
  }
}

scanPage();
setTimeout(() => scanPage(), 1500);
setTimeout(() => scanPage(), 3500);