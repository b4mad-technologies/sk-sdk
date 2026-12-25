import { authoringDocMetadata, discoverDocs } from "@spellkave/author-tools";
import { describe, expect, it } from "vitest";
import { readPublicDocs } from "../public-docs.ts";

const details = (result: ReturnType<typeof readPublicDocs>) => result.structuredContent as Record<string, unknown> & { ids?: string[] };

describe("readPublicDocs", () => {
	it("serves discovery with reference metadata by default and only player pages to a player", () => {
		const answer = readPublicDocs({});
		const whole = details(answer);
		const expectedIds = discoverDocs();
		expect(whole.total).toBe(expectedIds.length);
		const text = (answer.content[0] as { text: string }).text;
		expect(text.startsWith(`${expectedIds.length} docs`)).toBe(true);
		// Validate the selected form without pinning page order or corpus size.
		const form = whole.index_form;
		expect(["full", "short", "titles", "ids", "groups", "count"]).toContain(form);
		if (form === "groups" || form === "count") {
			expect(whole.ids).toEqual([]);
			if (form === "groups") {
				expect(whole.groups).toBeInstanceOf(Array);
				expect((whole.groups as string[]).length).toBeGreaterThan(0);
				for (const group of whole.groups as string[]) expect(text).toContain(group);
			} else expect(text).toContain("too many to list or group");
		} else {
			expect([...(whole.ids ?? [])].sort()).toEqual(expectedIds.filter((id) => ["tested", "origin"].includes(authoringDocMetadata(id)?.quality ?? "")));
			const header = form === "ids" ? "id" : form === "titles" ? "id | title" : "id | title | kind | summary";
			expect(text.split("\n")).toContain(header);
			for (const id of whole.ids ?? []) expect(text).toContain(id);
			expect(text).toContain("patterns/ |");
		}
		expect(readPublicDocs({}, undefined, "author")).toEqual(answer);

		const player = details(readPublicDocs({}, undefined, "player"));
		expect(player.ids).toEqual(["first-life", "first-meal", "currents", "food-particles", "sensing", "harm-and-shelter", "agents", "cli/configure", "player/workflows"]);
		expect(readPublicDocs({ doc: "cli/configure" }, undefined, "player").isError).toBe(false);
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
