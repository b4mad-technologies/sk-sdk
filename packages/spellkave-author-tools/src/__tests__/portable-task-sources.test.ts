import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PLAYER_TOOL_NAMES } from "@spellkave/tool-contracts";
import { expect, it } from "vitest";
import { getAuthoringDoc, queryAuthoringDocs } from "../docs-corpus";


it("persona matrix preserves all task lenses and separates repository governance", () => {
	const doc = getAuthoringDoc("personas/access");
	for (const lens of [
		"Game System Author",
		"Adventure Author",
		"DM",
		"Elevated Player",
		"Player",
		"AI Inhabitant",
		"Observer",
		"Publisher/operator",
		"Kernel developer/CI maintainer",
		"Reviewer/canon steward",
	])
		expect(doc?.body).toContain(lens);
	expect(doc?.source_path).toBe("docs/guides/player-and-npc/persona-routes.md");
	expect(doc?.body).toContain("not a grant");
	expect(doc?.body).toContain("repository skills");
});
it("PLAYER owns its loop and every named gameplay tool belongs to the canonical roster", () => {
	const doc = getAuthoringDoc("player/workflows");
	expect(doc?.source_path).toBe("docs/guides/player-and-npc/player-loop.md");
	const names = [...(doc?.body ?? "").matchAll(/`(spellkave_[a-z_]+)`/g)].map((match) => match[1]);
	for (const name of names)
		if (name !== "spellkave_docs") expect(PLAYER_TOOL_NAMES).toContain(name);
});

it("finds the observer contract guide without upgrading its verification status", () => {
	for (const query of ["spectator", "read only observer"]) {
		const hits = queryAuthoringDocs(query, 5);
		expect(hits.map(({ item }) => item.id)).toContain("reading-a-world");
	}
	const doc = getAuthoringDoc("reading-a-world");
	expect(doc?.quality).toBe("unverified");
	expect(doc?.quality_evidence).toEqual([]);
	for (const id of [
		"client/reference/tables/world-identity-policy",
		"client/reference/views/actor-spatial-location",
		"client/reference/views/object-state",
		"roles", "dm-oversight", "reading-a-world", "playable-seats",
		"client/identity-and-seats", "client/reference/reducers/r-claim-actor",
	]) {
		expect(doc?.body).toContain(`\`${id}\``);
		expect(getAuthoringDoc(id), id).toBeDefined();
	}
});
