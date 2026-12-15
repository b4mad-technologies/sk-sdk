import { queryToolDef } from "@spellkave/author-tools";
import { describe, expect, it } from "vitest";
import { createLiveAuthorTarget } from "../../authoring";

const workspace = { readToml: () => null, writeToml: () => { throw Error("read only"); } };

describe("live query read coverage", () => {
	for (const owner of [true, false]) {
		it(`does not turn unmapped actor rows into empty results (owner=${owner})`, async () => {
			const target = createLiveAuthorTarget({
				db: { actor: { iter: () => [{ actorId: 7n, name: "Fixture actor" }] }, place_node: { iter: () => [] } },
				readsAsPublisher: () => false, readsAsWorldAdmin: () => owner,
			});
			const call = async (params: object) => (await queryToolDef.run({ workspace, target }, params, "read")).details as any;
			const summary = await call({});
			expect(summary).toMatchObject({ shape: "summary", ok: false, reason: "reader_unavailable", row_kinds: {} });
			expect(summary.read_coverage).toMatchObject({ scope: "caller", readable_kinds: ["place_nodes"] });
			expect(summary.read_coverage.unavailable_kinds).toContain("actors");
			for (const params of [{ kind: "actors" }, { kind: "actors", id: "fixture/actor" }]) {
				const result = await call(params);
				expect(result).toMatchObject({ ok: false, reason: "reader_unavailable", kind: "actors" });
				expect(result).not.toHaveProperty("items");
				expect(result).not.toHaveProperty("found");
			}
			const empty = await call({ kind: "place_nodes" });
			expect(empty).toMatchObject({ shape: "list", items: [], read_coverage: { readable_kinds: ["place_nodes"], unavailable_kinds: [] } });
			expect(empty.ok).not.toBe(false);
			expect(await call({ kind: "place_nodes", id: "fixture/missing", refs: "none" })).toMatchObject({ found: false });
			// Query reporting never changes validation lookups or write authority.
			expect(target.lookup("actors")).toEqual([]);
			expect(target.lookup("containment_policy_definition")).toEqual([]);
		});
	}
	it("distinguishes missing and disconnected readers from accessible empty tables", async () => {
		for (const target of [createLiveAuthorTarget({ db: undefined }), createLiveAuthorTarget({ db: {} })]) {
			for (const params of [{}, { kind: "place_nodes" }, { kind: "place_nodes", id: "fixture/missing" }]) {
				const result = (await queryToolDef.run({ workspace, target }, params, "read")).details as any;
				expect(result).toMatchObject({ ok: false, reason: "reader_unavailable" });
				expect(result).not.toHaveProperty("found");
			}
		}
	});
	it("does not label unavailable inbound discovery as no references", async () => {
		const target = createLiveAuthorTarget({ db: { place_node: { iter: () => [{ nodeId: "fixture/node", placeGraphId: "fixture/graph", bundleId: "fixture" }] } } });
		const result = (await queryToolDef.run({ workspace, target }, { kind: "place_nodes", id: "fixture/node" }, "read")).details as any;
		expect(result).toMatchObject({ found: true, ok: false, reason: "reader_unavailable" });
		expect(result).not.toHaveProperty("inbound_refs");
		expect(result.outbound_refs).toBeInstanceOf(Array);
	});
	it("does not silently discard legacy raw rows that lack manifest identities", async () => {
		const db = { actor: { iter: () => [{ actorId: 7n, name: "Fixture actor" }] } };
		for (const params of [{}, { kind: "actors" }, { kind: "actors", id: "fixture/actor" }]) {
			const result = (await queryToolDef.run({ workspace, db }, params, "read")).details as any;
			expect(result).toMatchObject({ ok: false, reason: "reader_unavailable" });
			expect(result).not.toHaveProperty("items");
			expect(result).not.toHaveProperty("found");
		}
	});
	it("requires every reader component and retains scope checks before cached rows", async () => {
		let publisher = true;
		const target = createLiveAuthorTarget({ db: { containment_policy_definition: { iter: () => [] } },
			readsAsPublisher: () => publisher, readsAsWorldAdmin: () => true, cacheRows: true });
		expect(target.readRows!("containment_policy_definition")).toEqual([]);
		publisher = false;
		expect(() => target.readRows!("containment_policy_definition")).toThrow("reader_unavailable");
		expect(target.lookup("containment_policy_definition")).toEqual([]);
		for (const kind of ["metadata_attachments", "actor_spatial_locations"]) {
			expect(() => target.readRows!(kind)).toThrow("reader_unavailable");
		}
	});
});
