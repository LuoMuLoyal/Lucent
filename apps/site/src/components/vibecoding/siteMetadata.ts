import { site } from "@/lib/sites";

export const siteMetadata = {
	origin: site.origin,
	path: "/vibecoding/",
	title: "Luminous — a composable agent of sparse records and a knowledge hypergraph",
	description:
		"Jot down one entry. Behind it, multiple agents silently synthesise your records with the knowledge hypergraph, then proactively hand you a conclusion — in a composable interface, with capabilities you can extend.",
	openGraphImagePath: "/vibecoding/og.png",
} as const;
