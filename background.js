const HEIC_REGEX = /\.(heic|heif)(\?|#|$)/i;

// 1. Cegat pembukaan URL .heic langsung di tab baru (main_frame)
browser.webRequest.onBeforeRequest.addListener(
	(details) => {
		if (HEIC_REGEX.test(details.url)) {
			const redirectUrl =
				browser.runtime.getURL("viewer.html") +
				"?src=" +
				encodeURIComponent(details.url);
			return { redirectUrl };
		}
	},
	{ urls: ["<all_urls>"], types: ["main_frame"] },
	["blocking"]
);

// 2. Proxy fetch untuk content.js agar terhindar dari blokir CORS di halaman web
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
	if (message.type === "FETCH_HEIC" && message.url) {
		fetch(message.url)
			.then((res) => {
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				return res.arrayBuffer();
			})
			.then((buffer) => {
				sendResponse({ ok: true, buffer: Array.from(new Uint8Array(buffer)) });
			})
			.catch((err) => {
				sendResponse({ ok: false, error: err.message });
			});
		return true; // Menandakan respons bersifat asynchronous
	}
});
