import { site, socialPreviewImage, withBase } from "@/lib/sites";

export const siteMetadata = {
	origin: site.origin,
	path: "/write/",
	title: "Luminous — a composable agent of sparse records and a knowledge hypergraph",
	description:
		"Jot down one entry. Behind it, multiple agents silently synthesise your records with the knowledge hypergraph, then proactively hand you a conclusion — in a composable interface, with capabilities you can extend.",
	openGraphImagePath: socialPreviewImage,
} as const;

const landingReadyScript = `document.documentElement.dataset.enhanced = "true";
window.setTimeout(() => {
  if (document.documentElement.dataset.landingReady !== "true") {
    delete document.documentElement.dataset.enhanced;
  }
}, 3000);`;

/** Head shared by `/write/`, `/note/`, and `/thread/`. Canonical stays on `/write/`. */
export function promoRouteHead() {
	const canonicalUrl = new URL(siteMetadata.path, siteMetadata.origin);
	return {
		meta: [
			{ title: siteMetadata.title },
			{ name: "description", content: siteMetadata.description },
			{ property: "og:type", content: "website" },
			{ property: "og:title", content: siteMetadata.title },
			{ property: "og:description", content: siteMetadata.description },
			{ property: "og:url", content: canonicalUrl.href },
			{ property: "og:image", content: siteMetadata.openGraphImagePath },
			{ name: "twitter:card", content: "summary_large_image" },
			{ name: "twitter:image", content: siteMetadata.openGraphImagePath },
		],
		links: [
			{ rel: "canonical", href: canonicalUrl.href },
			{ rel: "icon", href: withBase("/favicon.svg"), type: "image/svg+xml" },
		],
		scripts: [{ children: landingReadyScript }],
	};
}
