import { describe, expect, it } from "vitest";
import { isAuthoringDocForAudience, isSupportedAuthoringDoc } from "@spellkave/world-manifest/tooling";
import { authoringCollectionMetadata, authoringDocMetadata, listAuthoringDocs } from "../docs-corpus";

// The pages a reader without AUTHOR tools is served. A change here is a
// deliberate decision about what players read, so the list is pinned.
const PLAYER_DOC_IDS = ["cli/configure", "player/workflows"];

const playerDocs = () =>
	listAuthoringDocs().filter((doc) => isAuthoringDocForAudience(doc, "player"));

describe("corpus audience", () => {
	it("tags exactly the pinned player pages, with explicit verification status", () => {
		const docs = playerDocs();
		expect(docs.map((doc) => doc.id).sort()).toEqual(PLAYER_DOC_IDS);
		for (const doc of docs) {
			if (doc.id === "cli/configure") {
				expect(doc.quality).toBe("unverified");
				expect(isSupportedAuthoringDoc(doc)).toBe(false);
			} else expect(isSupportedAuthoringDoc(doc), doc.id).toBe(true);
		}
	});

	it("uses only known audience values and never an empty list", () => {
		for (const doc of listAuthoringDocs()) {
			if (doc.audience === undefined) continue;
			expect(doc.audience.length, doc.id).toBeGreaterThan(0);
			for (const value of doc.audience) expect(["player", "author", "developer"], doc.id).toContain(value);
		}
	});

	it("keeps the author view the whole corpus", () => {
		for (const doc of listAuthoringDocs()) expect(isAuthoringDocForAudience(doc, "author")).toBe(true);
	});

	it("treats a page without audience as author-only", () => {
		// Every page states its audience in front matter; the rule still covers a page that does not.
		for (const doc of listAuthoringDocs())
			expect(isAuthoringDocForAudience({ ...doc, audience: undefined }, "player"), doc.id).toBe(false);
	});

	it("leaves the AUTHOR tool reference, modding on-ramp and manifest format out of the player view", () => {
		const ids = new Set(playerDocs().map((doc) => doc.id));
		for (const id of [
			"tool-reference",
			"onramp",
			"manifest-format",
			"dsl-grammar",
			"cli/workflows",
			"personas/access",
		]) {
			expect(ids.has(id), id).toBe(false);
		}
	});

	it("links a player page only to player pages", () => {
		const ids = new Set(playerDocs().map((doc) => doc.id));
		for (const doc of playerDocs()) {
			for (const link of authoringDocMetadata(doc.id, undefined, "player")?.links ?? []) {
				expect(ids.has(link.document_id), `${doc.id} → ${link.document_id}`).toBe(true);
			}
		}
	});

	it("names in a player page's prose only doc ids the player view serves", () => {
		const all = new Set(listAuthoringDocs().map((doc) => doc.id));
		const visible = new Set(playerDocs().map((doc) => doc.id));
		for (const doc of playerDocs()) {
			const named = new Set<string>();
			// Quoted, backticked or linked mentions of any id.
			for (const match of doc.body.matchAll(/`([^`\n]+)`|'([^'\n]+)'|"([^"\n]+)"|\]\(([^)\s#]+)/g)) {
				const token = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").replace(/\.md$/, "");
				if (all.has(token)) named.add(token);
			}
			// Bare mentions of ids that cannot be ordinary words.
			for (const id of all) {
				if (!/[/-]/.test(id)) continue;
				const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
				if (new RegExp(`(^|[^\\w/-])${escaped}($|[^\\w/-])`).test(doc.body)) named.add(id);
			}
			for (const id of named) expect(visible.has(id), `${doc.id} names ${id}`).toBe(true);
		}
	});

	it("drops links to author-only pages from player metadata before counting them", () => {
		const visible = new Set(playerDocs().map((doc) => doc.id));
		for (const doc of listAuthoringDocs()) {
			for (const link of authoringDocMetadata(doc.id, undefined, "player")?.links ?? []) {
				expect(visible.has(link.document_id) || link.document_id === doc.id, `${doc.id} → ${link.document_id}`).toBe(true);
			}
		}
		// The tool reference links many author pages: the author view counts them, the player view does not.
		const author = authoringDocMetadata("tool-reference");
		const player = authoringDocMetadata("tool-reference", undefined, "player");
		expect(author?.links_total ?? 0).toBeGreaterThan(16);
		expect(author?.links_truncated).toBe(true);
		expect(player?.links_total ?? 0).toBeLessThanOrEqual(visible.size);
		expect(player?.links_truncated).toBeUndefined();
	});

	it("gives each collection its own status and names no page for either view", () => {
		// Collection metadata describes the tool, independently of page quality.
		const author = authoringCollectionMetadata("author");
		expect(author).toMatchObject({ document_id: "index", content_status: "implemented" });
		expect(author?.links).toBeUndefined();
		expect(listAuthoringDocs().some((doc) => doc.id === author?.document_id)).toBe(false);
		const player = authoringCollectionMetadata("player");
		expect(player?.document_id).not.toBe("index");
		expect(listAuthoringDocs().some((doc) => doc.id === player?.document_id)).toBe(false);
		expect(player?.links).toBeUndefined();
	});
});
