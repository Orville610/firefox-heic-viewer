(() => {
	const HEIC_REGEX = /\.(heic|heif)(\?|#|$)/i;
	const processed = new WeakSet();
	let heifInstance = null;

	async function getHeif() {
		if (!heifInstance) {
			heifInstance = await libheif();
		}
		return heifInstance;
	}

	async function fetchBytes(url) {
		// Coba fetch lewat background.js dulu untuk menghindari CORS
		const resp = await browser.runtime.sendMessage({
			type: "FETCH_HEIC",
			url,
		});
		if (!resp || !resp.ok) {
			throw new Error(resp?.error || "Gagal mengambil file HEIC");
		}
		return new Uint8Array(resp.buffer);
	}

	async function decodeToBlobUrl(url) {
		const heif = await getHeif();
		const fileBytes = await fetchBytes(url);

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

		return await new Promise((resolve, reject) => {
			canvas.toBlob(
				(blob) => {
					if (!blob) return reject(new Error("Gagal membuat blob"));
					resolve(URL.createObjectURL(blob));
				},
				"image/png"
			);
		});
	}

	function inspectAndReplace(imgEl) {
		if (!imgEl || processed.has(imgEl)) return;
		const src = imgEl.currentSrc || imgEl.getAttribute("src") || "";
		if (!HEIC_REGEX.test(src)) return;

		processed.add(imgEl);
		decodeToBlobUrl(src)
			.then((blobUrl) => {
				imgEl.src = blobUrl;
				imgEl.removeAttribute("srcset");
			})
			.catch((err) => {
				console.warn("[Heic Viewer] Gagal render inline:", src, err);
			});
	}

	// Pindai gambar yang sudah ada
	document.querySelectorAll("img").forEach(inspectAndReplace);

	// Pantau gambar baru yang dimuat dinamis (misal saat scroll di TikTok)
	const observer = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			if (mutation.type === "attributes" && mutation.target.tagName === "IMG") {
				inspectAndReplace(mutation.target);
			}
			for (const node of mutation.addedNodes) {
				if (node.nodeType !== 1) continue;
				if (node.tagName === "IMG") {
					inspectAndReplace(node);
				} else if (node.querySelectorAll) {
					node.querySelectorAll("img").forEach(inspectAndReplace);
				}
			}
		}
	});

	observer.observe(document.documentElement, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["src", "srcset"],
	});
})();
