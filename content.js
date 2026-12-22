const processed = new Set();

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
      img.removeAttribute("srcset");
      img.src = objectUrl;
    }
  } catch (_) {
    // Ignore transient messaging errors
  }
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
      el.style.backgroundImage = `url("${objectUrl}")`;
    }
  } catch (_) {
    // Ignore transient messaging errors
  }
}

// Fallback otomatis untuk gambar yang gagal dirender Firefox (termasuk CDN tanpa ekstensi .heic)
document.addEventListener(
  "error",
  (event) => {
    const img = event.target;
    if (!img || img.tagName !== "IMG") return;
    const candidate = img.currentSrc || img.src;
    if (candidate) replaceImg(img, candidate);
  },
  true
);

function scanPage(root = document) {
  // Scan <img> berekstensi .heic/.heif
  const imgs = root.querySelectorAll("img");
  for (const img of imgs) {
    const candidate = img.currentSrc || img.src;
    if (candidate && isHeicUrl(candidate)) {
      replaceImg(img, candidate);
    }
  }

  // Scan inline style background-image berekstensi .heic/.heif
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