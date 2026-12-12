import { discoverDocs } from "@spellkave/author-tools";
import { describe, expect, it } from "vitest";
import { readPublicDocs } from "../public-docs.ts";

const details = (result: ReturnType<typeof readPublicDocs>) => result.structuredContent as Record<string, unknown> & { ids?: string[] };

describe("readPublicDocs", () => {
	it("serves discovery with reference metadata by default and only player pages to a player", () => {
		const answer = readPublicDocs({});
		const whole = details(answer);
		const expectedIds = discoverDocs();
		expect([...(whole.ids ?? [])].sort()).toEqual(expectedIds);
		// References share one compact group; the structure holds every listed id.
		const text = (answer.content[0] as { text: string }).text;
		expect(text.startsWith(`${expectedIds.length} docs. `)).toBe(true);
		// The index may choose compact lines as the published corpus grows.
		expect(text).toMatch(/\nid \| title(?: \| kind \| summary)?\nfirst-world \| /);
		expect(readPublicDocs({}, undefined, "author")).toEqual(answer);

		const player = details(readPublicDocs({}, undefined, "player"));
		expect(player.ids).toEqual(["player/workflows"]);
	});

	it("answers a player's fetch of an author-only page as an unknown id", () => {
		const hidden = readPublicDocs({ doc: "onramp" }, undefined, "player");
		expect(hidden.isError).toBe(true);
		expect(details(hidden)).toMatchObject({ error: "unknown_doc", doc: null });
		expect(readPublicDocs({ doc: "onramp" }).isError).toBe(false);
	});
});

// Public MCP docs use this port directly, without opening a world session.
it("points world API names and unknown docs to explain in text only", () => {
	for (const args of [{ query: "r_manipulate" }, { doc: "entity" }, { doc: "no-such-doc" }]) {
		const answer = readPublicDocs(args);
		expect((answer.content[0] as { text: string }).text).toContain("explain");
		expect(details(answer)).not.toHaveProperty("explain");
		expect(answer.isError).toBe("doc" in args);
	}
});
