const processed = new Set();

function isHeicUrl(url) {
  return /\.(heic|heif)(\?|#|$)/i.test(url);
}

async function replaceImg(img, sourceUrl) {
  if (!sourceUrl || processed.has(sourceUrl)) return;
  processed.add(sourceUrl);

  try {
    const res = await browser.runtime.sendMessage({
      type: "DECODE_HEIC",
      url: sourceUrl,
    });
    if (res && res.ok && res.dataUrl) {
      img.removeAttribute("srcset");
      img.src = res.dataUrl;
    }
  } catch (_) {
    // Ignore transient messaging errors
  }
}

function scanImages(root = document) {
  const imgs = root.querySelectorAll("img");
  for (const img of imgs) {
    const candidate = img.currentSrc || img.src;
    if (candidate && isHeicUrl(candidate)) {
      replaceImg(img, candidate);
    }
  }
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "HEIC_IMAGE_DETECTED" && msg.url) {
    const imgs = document.querySelectorAll("img");
    for (const img of imgs) {
      if (img.currentSrc === msg.url || img.src === msg.url) {
        replaceImg(img, msg.url);
      }
    }
  }
});

scanImages();

const observer = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.tagName === "IMG") {
        const candidate = node.currentSrc || node.src;
        if (candidate && isHeicUrl(candidate)) {
          replaceImg(node, candidate);
        }
      } else {
        scanImages(node);
      }
    }
  }
});

observer.observe(document.documentElement, {
  childList: true,
  subtree: true,
});