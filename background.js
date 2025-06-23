browser.webRequest.onBeforeRequest.addListener(
	details => {
		console.log("bg running");
		if(details.url.endsWith(".heic")){
			const redirectUrl = browser.runtime.getURL("viewer.html") + "?src=" + encodeURIComponent(details.url);
			return { redirectUrl };
		}
	},
	{ urls: ["<all_urls>"], types: ["main_frame"] },
	["blocking"]
);
