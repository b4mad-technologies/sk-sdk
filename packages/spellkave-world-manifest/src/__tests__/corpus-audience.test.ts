import { describe, expect, it } from "vitest";
import {
	authoringDocMetadata,
	isAuthoringDocForAudience,
	isSupportedAuthoringDoc,
	listAuthoringDocs,
} from "../index";

// The pages a reader without AUTHOR tools is served. A change here is a
// deliberate decision about what players read, so the list is pinned.
const PLAYER_DOC_IDS = ["personas/access", "player/workflows"];

const playerDocs = () =>
	listAuthoringDocs().filter((doc) => isAuthoringDocForAudience(doc, "player"));

describe("corpus audience", () => {
	it("tags exactly the pinned player pages, each a supported page", () => {
		const docs = playerDocs();
		expect(docs.map((doc) => doc.id).sort()).toEqual(PLAYER_DOC_IDS);
		for (const doc of docs) expect(isSupportedAuthoringDoc(doc), doc.id).toBe(true);
	});

	it("uses only known audience values and never an empty list", () => {
		for (const doc of listAuthoringDocs()) {
			if (doc.audience === undefined) continue;
			expect(doc.audience.length, doc.id).toBeGreaterThan(0);
			for (const value of doc.audience) expect(["player", "author"], doc.id).toContain(value);
		}
	});

	it("keeps the author view the whole corpus", () => {
		for (const doc of listAuthoringDocs()) expect(isAuthoringDocForAudience(doc, "author")).toBe(true);
	});

	it("treats a page without audience as author-only", () => {
		const untagged = listAuthoringDocs().filter((doc) => doc.audience === undefined);
		expect(untagged.length).toBeGreaterThan(0);
		for (const doc of untagged) expect(isAuthoringDocForAudience(doc, "player"), doc.id).toBe(false);
	});

	it("leaves the AUTHOR tool reference, modding on-ramp and manifest format out of the player view", () => {
		const ids = new Set(playerDocs().map((doc) => doc.id));
		for (const id of ["tool-reference", "onramp", "manifest-format", "dsl-grammar", "index", "cli/workflows"]) {
			expect(ids.has(id), id).toBe(false);
		}
	});

	it("links a player page only to player pages", () => {
		const ids = new Set(playerDocs().map((doc) => doc.id));
		for (const doc of playerDocs()) {
			for (const link of authoringDocMetadata(doc.id)?.links ?? []) {
				expect(ids.has(link.document_id), `${doc.id} → ${link.document_id}`).toBe(true);
			}
		}
	});
});
