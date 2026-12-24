// The docs tool's host-fixed audience: one implementation behind index, query,
// fetch and section lookup. The author view follows the corpus publication policy.

import { selectDocsPages } from "../docs-answer";
import { DOCS_TOOL, toolContractsForRole } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";
import { listAuthoringDocs, queryAuthoringDocs, PLAYER_DOCS_COLLECTION_ID } from "../docs-corpus";
import { discoverDocs, docIndex, fetchDoc, queryDocs, resolveDocsResult } from "../authoring";

const PLAYER_DOC_IDS = ["agents", "cli/configure", "currents", "first-life", "first-meal", "food-particles", "harm-and-shelter", "player/workflows", "sensing"];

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

	it("keeps the author index complete and known pages searchable as the corpus grows", () => {
		const index = resolveDocsResult({});
		if (index.shape !== "index") throw new Error("expected the index");
		const docs = docIndex().map((doc) => ({ ...doc, id: doc.rel }));
		expect(index.total).toBe(docs.length);
		const named = new Set([...index.ids, ...selectDocsPages(docs, index.groups ?? []).map((doc) => doc.id)]);
		for (const doc of listAuthoringDocs().filter((doc) => ["tested", "origin"].includes(doc.quality ?? "")))
			expect(named.has(doc.id), doc.id).toBe(true);
		expect(index.metadata?.document_id).toBe("index");
		for (const [query, id] of [
			["manifest format schema version", "manifest-format"],
			["dm oversight", "dm-oversight"],
			["reaction window", "getting-started-with-verbs"],
			["spell", "aoe-damage-spell"],
		]) {
			const hits = queryAuthoringDocs(query!, listAuthoringDocs().length);
			expect(hits.map((hit) => hit.item.id), query).toContain(id);
		}
	});

	it("names no hidden page in a player's collection metadata", () => {
		for (const params of [{}, { query: "refusal" }, { doc: "tool-reference" }]) {
			const result = resolveDocsResult(params, undefined, "player");
			expect(result.metadata?.document_id).toBe(PLAYER_DOCS_COLLECTION_ID);
		}
	});

	it("ignores an audience smuggled into the model's arguments", () => {
		const forged = { audience: "author" } as Record<string, unknown>;
		const index = resolveDocsResult(forged as never, undefined, "player");
		if (index.shape !== "index") throw new Error("expected the index");
		expect(index.ids.sort()).toEqual(PLAYER_DOC_IDS);
		const hidden = resolveDocsResult({ doc: "tool-reference", ...forged } as never, undefined, "player");
		expect(hidden).toMatchObject({ ok: false, error: "unknown_doc" });
	});

	it("indexes only player pages for a player", () => {
		const result = resolveDocsResult({}, undefined, "player");
		expect(result.shape).toBe("index");
		if (result.shape !== "index") return;
		expect(result.ids.sort()).toEqual(PLAYER_DOC_IDS);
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
		expect(queryDocs("refusal", { audience: "player" }).map((hit) => hit.rel)).toEqual(expect.arrayContaining(["player/workflows", "first-meal"]));
		for (const query of ["cell", "feed", "first life"])
			expect(queryDocs(query, { audience: "player" }).map((hit) => hit.rel)).toContain("first-meal");
		expect(queryDocs("orient", { docPaths: ["player/"], audience: "player" }).map((hit) => hit.rel)).toEqual([
			"player/workflows",
		]);
		// doc_paths can only narrow the player view, never widen it.
		expect(queryDocs("tool", { docPaths: ["tool-reference"], audience: "player" })).toEqual([]);
	});

	it("answers a player's fetch of an author-only page like an unknown id, suggesting only player pages", () => {
		const result = resolveDocsResult({ doc: "tool-reference" }, undefined, "player");
		expect(result).toMatchObject({ shape: "doc", ok: false, doc: null, error: "unknown_doc" });
		if (!("ids" in result)) return;
		expect(result.ids).toHaveLength(5);
		expect(new Set(result.ids).size).toBe(5);
		for (const id of result.ids) expect(PLAYER_DOC_IDS).toContain(id);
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
		expect(unknown).toMatchObject({ shape: "doc", ok: false, error: "unknown_section", metadata: { document_id: "player/workflows" } });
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
			const body = doc && "text" in doc ? doc.text : "";
			for (const name of authorOnly) expect(body.includes(name), `${id} names ${name}`).toBe(false);
		}
	});
});
