(() => {
	const readyMap = new Map();

	function applyImage(imgEl, url, dataUrl) {
		const src = imgEl.getAttribute("src") || "";
		const srcset = imgEl.getAttribute("srcset") || "";
		if (src === url || srcset.includes(url)) {
			imgEl.src = dataUrl;
			imgEl.removeAttribute("srcset");
		}
	}

	// Terima gambar PNG yang sudah selesai di-decode dari background.js
	browser.runtime.onMessage.addListener((message) => {
		if (message.type === "HEIC_READY" && message.url && message.dataUrl) {
			readyMap.set(message.url, message.dataUrl);
			document.querySelectorAll("img").forEach((imgEl) => {
				applyImage(imgEl, message.url, message.dataUrl);
			});
		}
	});

	// Pantau jika React di TikTok merender ulang elemen <img>
	const observer = new MutationObserver((mutations) => {
		if (readyMap.size === 0) return;
		for (const mutation of mutations) {
			for (const node of mutation.addedNodes) {
				if (node.nodeType !== 1) continue;
				const imgs = node.tagName === "IMG" ? [node] : node.querySelectorAll?.("img") || [];
				for (const imgEl of imgs) {
					for (const [url, dataUrl] of readyMap.entries()) {
						applyImage(imgEl, url, dataUrl);
					}
				}
			}
		}
	});

	observer.observe(document.documentElement, {
		childList: true,
		subtree: true,
	});
})();