(async () => {
	const HEIC_REGEX = /\.(heic|heif)(\?|#|$)/i;
	const urlParams = new URLSearchParams(window.location.search);
	const src = urlParams.get("src");

	if (!src || !HEIC_REGEX.test(src)) return;

	const heif = await libheif();
	const res = await fetch(src);
	const buffer = await res.arrayBuffer();
	const file = new Uint8Array(buffer);

	const decoder = new heif.HeifDecoder();
	const data = decoder.decode(file);
	if (!data || data.length === 0) return;

	const img = data[0];
	const width = img.get_width();
	const height = img.get_height();

	const canvas = document.getElementById("canvas");
	canvas.width = width;
	canvas.height = height;

	const context = canvas.getContext("2d");
	const imageData = context.createImageData(width, height);

	await new Promise((resolve, reject) => {
		img.display(imageData, (displayData) => {
			if (!displayData) {
				return reject(new Error("Processing error!"));
			}
			resolve();
		});
	});

	context.putImageData(imageData, 0, 0);
})();
