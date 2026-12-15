// embedded-manifest: {"category": "schema_object_oracle", "rationale": "A staged actor proves live inventory counts cannot be inflated by the scratch workspace."}
import { queryToolDef } from "@spellkave/author-tools";
import { renderSchemaManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import { createLiveAuthorTarget } from "../../authoring";

const workspace = { readToml: () => null, writeToml: () => { throw Error("read only"); } };
const table = (rows: Record<string, unknown>[]) => ({ iter: () => rows });
const bodyId = 9007199254740993n;
function fixture(populated = true) {
	return {
		actor: table(populated ? [{ actorId: 7n, currentBody: bodyId, name: "Fixture actor" }] : []),
		entity: table(populated ? [{ entityId: bodyId, kind: "player", name: "Fixture body" }] : []),
		manifest_authored_entity: table(populated ? [{ manifestKey: "fixture:fixture/actor", bundleId: "fixture", entityId: bodyId }] : []),
		manifest_authored_entity_coverage: table([{ status: "complete", projectionVersion: 1 }]),
		actor_spatial_location: table([]),
	};
}
const call = async (target: ReturnType<typeof createLiveAuthorTarget>, params: object) =>
	(await queryToolDef.run({ workspace, target }, params, "read")).details as any;

describe("authored actor inventory through admitted public reads", () => {
	for (const seat of ["owner", "publisher", "player"] as const) {
		it(`proves populated and empty inventory without scene positions (${seat})`, async () => {
			for (const populated of [true, false]) {
				const target = createLiveAuthorTarget({ db: fixture(populated), readsAsPublisher: () => seat === "publisher", readsAsWorldAdmin: () => seat === "owner" });
				const summary = await call(target, {});
				expect(summary.read_coverage.row_counts.actors).toBe(populated ? 1 : 0);
				expect(summary.read_coverage.readable_kinds).toContain("actors");
				const list = await call(target, { kind: "actors", fields: "preferred" });
				expect(list.ok).not.toBe(false);
				expect(list.items).toEqual(populated ? [{ id: "fixture/actor", bundle_id: "fixture", name: "Fixture actor", actor_id: "7", current_body: String(bodyId) }] : []);
				const detail = await call(target, { kind: "actors", id: "fixture/actor", refs: "none" });
				expect(detail.found).toBe(populated);
				if (populated) expect(detail).toMatchObject({ source: "live", row: { actor_id: "7", current_body: String(bodyId), entity_key: "fixture/actor" } });
				expect(await call(target, { kind: "actors", id: "fixture/not-found", refs: "none" })).toMatchObject({
					found: false, read_coverage: { row_counts: { actors: populated ? 1 : 0 } },
				});
				// Stored principal evidence supplies neither positions nor control and
				// does not add instance rows to authoring validation.
				expect(target.lookup("actors")).toEqual([]);
			}
		});
	}
	it.each([undefined, "incomplete", "outside_read_scope", "reader_unavailable"])("does not prove zero with %s mapping coverage", async status => {
		const db = fixture(false);
		db.manifest_authored_entity_coverage = table(status ? [{ status, projectionVersion: 1 }] : []);
		const target = createLiveAuthorTarget({ db, readsAsWorldAdmin: () => true, readsAsPublisher: () => false });
		for (const params of [{}, { kind: "actors" }, { kind: "actors", id: "fixture/actor" }]) {
			const result = await call(target, params);
			expect(result).toMatchObject({ ok: false, reason: "reader_unavailable" });
			expect(result.read_coverage.unavailable_kinds).toContain("actors");
			expect(result.read_coverage.row_counts).not.toHaveProperty("actors");
			expect(result).not.toHaveProperty("found");
			expect(result).not.toHaveProperty("items");
		}
	});
	it("refuses an unmapped current body without leaking the hidden key or falling back", async () => {
		const db = fixture();
		db.actor = table([{ actorId: 7n, currentBody: bodyId + 1n, name: "Unadmitted principal" }]);
		const guarded = new Proxy(db, { get(target, key, receiver) {
			if (String(key).startsWith("raw_") || String(key).startsWith("operator_")) throw Error("privileged fallback attempted");
			return Reflect.get(target, key, receiver);
		} });
		const target = createLiveAuthorTarget({ db: guarded, readsAsPublisher: () => false, readsAsWorldAdmin: () => true });
		const result = await call(target, { kind: "actors" });
		expect(result).toMatchObject({ ok: false, reason: "reader_unavailable" });
		expect(result).not.toHaveProperty("items");
		expect(result.read_coverage.row_counts).not.toHaveProperty("actors");
		expect(JSON.stringify(result)).not.toContain("Unadmitted principal");
		expect(JSON.stringify(result)).not.toContain(String(bodyId + 1n));
	});
	it("does not collapse two principals that inhabit one authored body", async () => {
		const db = fixture();
		db.actor = table([{ actorId: 7n, currentBody: bodyId }, { actorId: 8n, currentBody: bodyId }]);
		expect(await call(createLiveAuthorTarget({ db }), { kind: "actors" })).toMatchObject({ ok: false, reason: "reader_unavailable" });
	});
	it("keeps inventory counts complete beyond the projector's default page and before list filters", async () => {
		const db = fixture(false);
		const ids = Array.from({ length: 64 }, (_, i) => BigInt(i + 1));
		db.actor = table(ids.map(id => ({ actorId: id + 100n, currentBody: id, name: `Fixture ${id}` })));
		db.entity = table(ids.map(id => ({ entityId: id })));
		db.manifest_authored_entity = table(ids.map(id => ({ entityId: id, bundleId: "fixture", manifestKey: `fixture:fixture/actor-${id}` })));
		const target = createLiveAuthorTarget({ db });
		expect(target.readRows!("actors")).toHaveLength(64);
		const result = await call(target, { kind: "actors", pattern: "actor-64" });
		expect(result.items).toEqual([{ id: "fixture/actor-64", bundle_id: "fixture" }]);
		expect(result.read_coverage.row_counts.actors).toBe(64);
	});
	it("keeps live counts separate from workspace rows and detail precedence", async () => {
		const target = createLiveAuthorTarget({ db: fixture() });
		const staged = renderSchemaManifest({ schema_version: "1.0.0", actors: [
			{ entity_key: "fixture/actor", bundle_id: "fixture", name: "Staged replacement" },
			{ entity_key: "fixture/staged", bundle_id: "fixture", name: "Staged actor" },
		] });
		const context = { target, workspace: { ...workspace, readToml: () => staged } };
		const list = (await queryToolDef.run(context, { kind: "actors" }, "read")).details as any;
		expect(list.items).toHaveLength(2);
		expect(list.read_coverage.row_counts.actors).toBe(1);
		const detail = (await queryToolDef.run(context, { kind: "actors", id: "fixture/actor", refs: "none" }, "read")).details as any;
		expect(detail).toMatchObject({ source: "workspace", row: { name: "Staged replacement" } });
	});
	it.each(["version", "duplicate-marker", "missing-entity", "missing-actor-table", "duplicate-key"])("does not claim complete inventory with %s", async failure => {
		const db = fixture();
		if (failure === "version") db.manifest_authored_entity_coverage = table([{ status: "complete", projectionVersion: 2 }]);
		if (failure === "duplicate-marker") db.manifest_authored_entity_coverage = table([{ status: "complete", projectionVersion: 1 }, { status: "complete", projectionVersion: 1 }]);
		if (failure === "missing-entity") db.entity = table([]);
		if (failure === "duplicate-key") db.manifest_authored_entity = table([
			{ manifestKey: "fixture:fixture/actor", bundleId: "fixture", entityId: bodyId },
			{ manifestKey: "fixture:fixture/alias", bundleId: "fixture", entityId: bodyId },
		]);
		const captured = { ...db, ...(failure === "missing-actor-table" ? { actor: undefined } : {}) };
		const result = await call(createLiveAuthorTarget({ db: captured }), { kind: "actors" });
		expect(result).toMatchObject({ ok: false, reason: "reader_unavailable" });
		expect(result.read_coverage.row_counts).not.toHaveProperty("actors");
	});
});
