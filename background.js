const HEIC_REGEX = /\.(heic|heif)(\?|#|$)/i;
let heifInstance = null;
const decodedCache = new Map(); // hasil PNG 1:1 (lossless)
const pendingJobs = new Map();  // cegah decode dobel untuk URL yang sama

async function getHeif() {
	if (!heifInstance) {
		heifInstance = await libheif();
	}
	return heifInstance;
}

async function decodeHeicToPng(url) {
	if (decodedCache.has(url)) return decodedCache.get(url);
	if (pendingJobs.has(url)) return pendingJobs.get(url);

	const job = (async () => {
		const res = await fetch(url, { cache: "force-cache" });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const buffer = await res.arrayBuffer();
		const fileBytes = new Uint8Array(buffer);

		const heif = await getHeif();
		const decoder = new heif.HeifDecoder();
		const data = decoder.decode(fileBytes);
		if (!data || data.length === 0) {
			throw new Error("Format HEIC tidak valid atau kosong");
		}

		const img = data[0];
		const width = img.get_width();
		const height = img.get_height();

		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;

		const ctx = canvas.getContext("2d");
		const imageData = ctx.createImageData(width, height);

		await new Promise((resolve, reject) => {
			img.display(imageData, (displayData) => {
				if (!displayData) return reject(new Error("Processing error!"));
				resolve();
			});
		});

		ctx.putImageData(imageData, 0, 0);
		// Tetap lossless PNG (1:1 tanpa kompresi lossy)
		const dataUrl = canvas.toDataURL("image/png");
		decodedCache.set(url, dataUrl);
		return dataUrl;
	})();

	pendingJobs.set(url, job);
	try {
		return await job;
	} finally {
		pendingJobs.delete(url);
	}
}

// 1. Cegat pembukaan URL .heic langsung di tab baru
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

// 2. Deteksi HEIC tanpa ekstensi di URL (termasuk imageset di TikTok)
browser.webRequest.onHeadersReceived.addListener(
	(details) => {
		if (details.tabId < 0 || !details.responseHeaders) return;

		const ctHeader = details.responseHeaders.find(
			(h) => h.name.toLowerCase() === "content-type"
		);
		if (!ctHeader || !ctHeader.value) return;

		const ct = ctHeader.value.toLowerCase();
		if (ct.includes("image/heic") || ct.includes("image/heif")) {
			decodeHeicToPng(details.url)
				.then((dataUrl) => {
					browser.tabs
						.sendMessage(details.tabId, {
							type: "HEIC_READY",
							url: details.url,
							dataUrl,
						})
						.catch(() => {});
				})
				.catch((err) => {
					console.warn("[Heic Viewer BG] Gagal decode:", details.url, err);
				});
		}
	},
	{ urls: ["<all_urls>"], types: ["image", "imageset"] },
	["responseHeaders"]
);