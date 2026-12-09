import { describe, expect, test } from "bun:test";
import { siteMetadata } from "./siteMetadata";

describe("vibecoding metadata", () => {
	test("uses the unified production route identity", () => {
		expect(new URL(siteMetadata.path, siteMetadata.origin).href).toBe(
			"https://lumi.devluo.com/write/",
		);
		expect(siteMetadata.openGraphImagePath).toBe(
			"https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/og/og.png",
		);
		expect(siteMetadata.title).toContain("Luminous");
	});
});
