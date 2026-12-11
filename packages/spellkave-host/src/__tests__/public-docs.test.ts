import { describe, expect, it } from "vitest";
import { readPublicDocs } from "../public-docs.ts";

const details = (result: ReturnType<typeof readPublicDocs>) => JSON.parse(result.content[0]!.text);

describe("readPublicDocs", () => {
	it("serves the whole corpus by default and only player pages to a player", () => {
		const whole = details(readPublicDocs({}));
		expect(whole.index.length).toBeGreaterThan(100);
		expect(details(readPublicDocs({}, undefined, "author"))).toEqual(whole);

		const player = details(readPublicDocs({}, undefined, "player"));
		expect(player.index.map((entry: { rel: string }) => entry.rel).sort()).toEqual([
			"personas/access",
			"player/workflows",
		]);
	});

	it("answers a player's fetch of an author-only page as an unknown id", () => {
		const hidden = readPublicDocs({ doc: "onramp" }, undefined, "player");
		expect(hidden.isError).toBe(true);
		expect(details(hidden)).toMatchObject({ unknown_id: "onramp", doc: null });
		expect(readPublicDocs({ doc: "onramp" }).isError).toBe(false);
	});
});
