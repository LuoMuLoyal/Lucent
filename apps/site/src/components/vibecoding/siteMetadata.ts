import { site, socialPreviewImage, withBase } from "@/lib/sites";

export const siteMetadata = {
	origin: site.origin,
	path: "/write/",
	title: "Luminous — a composable agent of sparse records and a knowledge hypergraph",
	description:
		"Luminous links your records and notes through the knowledge hypergraph. When an event needs handling, a background task returns a conclusion or suggestion with its reason attached. The interface is composed of components, and capabilities extend through connectors and skills.",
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
