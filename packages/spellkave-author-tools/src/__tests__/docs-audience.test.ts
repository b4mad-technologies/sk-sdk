// The docs tool's host-fixed audience: one implementation behind index, query,
// fetch and section lookup. The author view is the corpus exactly as before.

import { DOCS_TOOL, toolContractsForRole } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";
import { discoverDocs, docIndex, fetchDoc, queryDocs, resolveDocsResult } from "../authoring";

const PLAYER_DOC_IDS = ["personas/access", "player/workflows"];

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
