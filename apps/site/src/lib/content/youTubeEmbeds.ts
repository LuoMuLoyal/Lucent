const EMBED_HOST = /(https?:\/\/)(?:www\.)?youtube\.com\/embed\//g;

export function toNoCookieUrl(url: string): string {
	return url.replace(EMBED_HOST, "$1www.youtube-nocookie.com/embed/");
}

function isYouTubeEmbed(value: string): boolean {
	return /youtube(?:-nocookie)?\.com\/embed\//.test(value);
}

export function fixRawHtml(html: string): string {
	return html.replace(/<iframe\b[^>]*>/gi, (tag) => {
		if (!isYouTubeEmbed(tag)) return tag;
		let fixed = toNoCookieUrl(tag);
		if (!/\btitle\s*=/i.test(fixed))
			fixed = fixed.replace(/^<iframe/i, '<iframe title="YouTube video"');
		if (!/\bloading\s*=/i.test(fixed)) fixed = fixed.replace(/^<iframe/i, '<iframe loading="lazy"');
		return fixed;
	});
}
