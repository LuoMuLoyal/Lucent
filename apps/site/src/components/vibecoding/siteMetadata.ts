import { site } from "@/lib/sites";

export const siteMetadata = {
	origin: site.origin,
	path: "/vibecoding/",
	title: "Luminous — Parallel AI Coding Agents, Under Control",
	description:
		"Run parallel AI coding agents safely: each gets a clear plan, an isolated Git worktree, and a visible trail of progress you can review and trust.",
	openGraphImagePath: "/vibecoding/og.png",
} as const;
