// The docs tool's host-fixed audience: one implementation behind index, query,
// fetch and section lookup. The author view follows the corpus publication policy.

import { DOCS_TOOL, toolContractsForRole } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";
import { PLAYER_DOCS_COLLECTION_ID } from "../docs-corpus";
import { discoverDocs, docIndex, fetchDoc, queryDocs, resolveDocsResult } from "../authoring";

const PLAYER_DOC_IDS = ["player/workflows"];

describe("docs audience", () => {
	it("serves authors the same answers with or without an explicit audience", () => {
		for (const params of [
			{},
			{ query: "manifest format" },
			{ query: "orient", doc_paths: ["player/"] },
			{ doc: "tool-reference" },
			{ doc: "tool-reference", section: "spellkave_docs" },
			{ doc: "no-such-doc" },
			{ doc: "player/workflows", section: "no such heading" },
		]) {
			expect(resolveDocsResult(params, undefined, "author")).toEqual(resolveDocsResult(params));
		}
		expect(discoverDocs(undefined, "author")).toEqual(discoverDocs());
		expect(docIndex(undefined, "author")).toEqual(docIndex());
	});

	// Literal expectations, so a change in author ranking or order fails here.
	it("keeps the verified author index and ranking", () => {
		const index = resolveDocsResult({});
		if (index.shape !== "index") throw new Error("expected the index");
		expect(index.index).toHaveLength(26);
		expect(index.index.slice(0, 6).map((entry) => entry.rel)).toEqual([
			"first-place",
			"first-world",
			"behavior-composition",
			"cli/workflows",
			"damage-type-routing",
			"dm-oversight",
		]);
		expect(index.metadata?.document_id).toBe("index");
		const top = (query: string) => {
			const hits = resolveDocsResult({ query });
			if (hits.shape !== "hits") throw new Error("expected hits");
			return hits.hits.map((hit) => hit.rel);
		};
		// Reference pages are fetched by id, never hits.
		expect(top("manifest format schema version")).not.toContain("manifest-format");
		expect(top("dm oversight")).toEqual(["dm-oversight", "first-world", "player/workflows"]);
		expect(top("reaction window")).toEqual([
			"getting-started-with-verbs",
			"actor-identity-bindings",
			"patterns/consumable-inventory-consume",
		]);
		expect(top("spell")).toEqual(["aoe-damage-spell", "behavior-composition", "damage-type-routing"]);
	});

	it("names no hidden page in a player's collection metadata", () => {
		for (const params of [{}, { query: "refusal" }, { doc: "tool-reference" }]) {
			const result = resolveDocsResult(params, undefined, "player");
			expect(result.metadata?.document_id).toBe(PLAYER_DOCS_COLLECTION_ID);
			if ("index" in result) {
				for (const entry of result.index) expect(entry.metadata?.document_id).toBe(entry.rel);
			}
		}
	});

	it("ignores an audience smuggled into the model's arguments", () => {
		const forged = { audience: "author" } as Record<string, unknown>;
		const index = resolveDocsResult(forged as never, undefined, "player");
		if (index.shape !== "index") throw new Error("expected the index");
		expect(index.index.map((entry) => entry.rel)).toEqual(PLAYER_DOC_IDS);
		const hidden = resolveDocsResult({ doc: "tool-reference", ...forged } as never, undefined, "player");
		expect(hidden).toMatchObject({ ok: false, unknown_id: "tool-reference" });
	});

	it("indexes only player pages for a player", () => {
		const result = resolveDocsResult({}, undefined, "player");
		expect(result.shape).toBe("index");
		if (result.shape !== "index") return;
		expect(result.index.map((entry) => entry.rel).sort()).toEqual(PLAYER_DOC_IDS);
		expect(discoverDocs(undefined, "player")).toEqual(PLAYER_DOC_IDS);
	});

	it("searches only player pages for a player", () => {
		for (const query of ["manifest format", "tool reference AUTHOR verbs", "spellkave_define_session", "orient"]) {
			for (const hit of queryDocs(query, { limit: 50, audience: "player" })) {
				expect(PLAYER_DOC_IDS, `${query} → ${hit.rel}`).toContain(hit.rel);
			}
		}
		expect(queryDocs("orient", { audience: "player" }).map((hit) => hit.rel)).toContain("player/workflows");
		// The player field texts' own examples succeed in the player view.
		expect(queryDocs("refusal", { audience: "player" }).map((hit) => hit.rel)).toEqual(["player/workflows"]);
		expect(queryDocs("orient", { docPaths: ["player/"], audience: "player" }).map((hit) => hit.rel)).toEqual([
			"player/workflows",
		]);
		// doc_paths can only narrow the player view, never widen it.
		expect(queryDocs("tool", { docPaths: ["tool-reference"], audience: "player" })).toEqual([]);
	});

	it("answers a player's fetch of an author-only page like an unknown id, with the player index", () => {
		const result = resolveDocsResult({ doc: "tool-reference" }, undefined, "player");
		expect(result).toMatchObject({ shape: "doc", ok: false, doc: null, unknown_id: "tool-reference" });
		if (!("unknown_id" in result)) return;
		expect(result.index.map((entry) => entry.rel).sort()).toEqual(PLAYER_DOC_IDS);
		expect(fetchDoc("onramp", { audience: "player" })).toBeUndefined();
		expect(fetchDoc("tool-reference", { section: "spellkave_docs", audience: "player" })).toBeUndefined();
		// The answer to a missing page and to a hidden page has the same shape.
		const missing = resolveDocsResult({ doc: "no-such-doc" }, undefined, "player");
		expect(Object.keys(missing).sort()).toEqual(Object.keys(result).sort());
	});

	it("fetches player pages and their sections for a player", () => {
		const whole = resolveDocsResult({ doc: "player/workflows" }, undefined, "player");
		expect(whole).toMatchObject({ shape: "doc", doc: { rel: "player/workflows" } });
		const section = resolveDocsResult({ doc: "player/workflows", section: "Orient" }, undefined, "player");
		expect(section).toMatchObject({ shape: "doc", doc: { rel: "player/workflows", section: "Orient" } });
		const unknown = resolveDocsResult({ doc: "player/workflows", section: "Fact shape" }, undefined, "player");
		expect(unknown).toMatchObject({ shape: "doc", ok: false, unknown_section: "Fact shape", doc_id: "player/workflows" });
	});

	it("names no AUTHOR-only tool on a player page", () => {
		const playable = new Set(
			[...toolContractsForRole("PLAYER"), ...toolContractsForRole("DM")].map((tool) => tool.name),
		);
		const authorOnly = toolContractsForRole("AUTHOR")
			.map((tool) => tool.name)
			.filter((name) => !playable.has(name) && name !== DOCS_TOOL);
		for (const id of PLAYER_DOC_IDS) {
			const doc = fetchDoc(id, { full: true, audience: "player" });
			expect(doc).toBeDefined();
			const body = doc && "body" in doc ? doc.body : "";
			for (const name of authorOnly) expect(body.includes(name), `${id} names ${name}`).toBe(false);
		}
	});
});
