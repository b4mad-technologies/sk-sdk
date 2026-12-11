import { snapshotDbFromRows, catalogueRefusal, type FixtureRow } from "@spellkave/world-client/testing";
import { describe, expect, it } from "vitest";
import { readAuthoredEntityKeys, type SeedSession, seedTargetFromSession } from "../world-manifest";
import type { WorldBinding } from "../world-binding";

// The seam itself: the one binding call and the verdict read from the cache.
describe("seedTargetFromSession", () => {
	type Tables = {
		digests: FixtureRow<"manifest_apply_digest">[];
		outcomes: FixtureRow<"manifest_apply_outcome">[];
	};

	function fakeSession(onApply: (toml: string, tables: Tables) => void) {
		const tables: Tables = { digests: [], outcomes: [] };
		const sent: string[] = [];
		let disconnected = 0;
		const session: SeedSession = {
			conn: {
				reducers: {
					rApplyWorldManifest: async ({ toml }) => {
						sent.push(toml);
						onApply(toml, tables);
					},
				},
				db: snapshotDbFromRows({
					manifest_apply_digest: tables.digests,
					manifest_apply_outcome: tables.outcomes,
				}),
			},
			disconnect: () => {
				disconnected += 1;
			},
		};
		return { session, tables, sent, disconnected: () => disconnected };
	}

	const options = { label: "sk seed test", tolerateAlreadyApplied: false };

	it("calls the whole-manifest reducer once and returns the new seal", async () => {
		const fake = fakeSession((_toml, tables) => {
			tables.digests.push({ manifestDigest: "new-seal" });
		});
		fake.tables.digests.push({ manifestDigest: "older-seal" });

		const target = seedTargetFromSession(fake.session);
		expect(await target.applyWorldManifest("toml-text", options)).toEqual({
			ok: true,
			digest: "new-seal",
		});
		expect(fake.sent).toEqual(["toml-text"]);
		await target.close();
		expect(fake.disconnected()).toBe(1);
	});

	it("returns the server's failure outcome with its code", async () => {
		const fake = fakeSession((_toml, tables) => {
			tables.outcomes.push({ ok: false, applyId: 3n, digest: "", code: "MF-REF-001", message: "unknown reference" });
		});
		const result = await seedTargetFromSession(fake.session).applyWorldManifest("x", options);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.outcome?.code).toBe("MF-REF-001");
			expect(result.detail).toContain("unknown reference");
		}
	});

	it("returns a rejected reducer call as a failure, not a throw", async () => {
		const fake = fakeSession(() => {
			throw new Error("websocket closed");
		});
		const result = await seedTargetFromSession(fake.session).applyWorldManifest("x", options);
		expect(result).toMatchObject({ ok: false, detail: "websocket closed" });
	});

	it("maps an already-applied refusal to success only when tolerated", async () => {
		const refuse = () => {
			throw new Error(JSON.stringify(catalogueRefusal("MF-APPLY-012")));
		};
		const strict = await seedTargetFromSession(fakeSession(refuse).session).applyWorldManifest(
			"x",
			options,
		);
		expect(strict.ok).toBe(false);
		const tolerant = await seedTargetFromSession(fakeSession(refuse).session).applyWorldManifest("x", {
			...options,
			tolerateAlreadyApplied: true,
		});
		expect(tolerant).toEqual({ ok: true, alreadyApplied: true });
	});
});

// The loss check's read: publisher SQL first, the public bundle catalog when that read is not possible.
describe("readAuthoredEntityKeys", () => {
	function fakeWorld(publisher: boolean, bundles?: string[]): WorldBinding {
		const db = bundles === undefined ? {} : { mod_bundle: { iter: () => bundles.map((bundle_id) => ({ bundle_id })) } };
		return { session: { readsAsPublisher: publisher }, snapshot: () => db } as unknown as WorldBinding;
	}
	const rows = async () => [
		{ manifest_key: "one:one/a", bundle_id: "one", entity_id: 1n },
		{ manifest_key: "two:two/a", bundle_id: "two", entity_id: 2n },
		{ manifest_key: "other:other/a", bundle_id: "other", entity_id: 3n },
	];

	it("groups the publisher's authored keys by the asked bundles", async () => {
		const sent: string[] = [];
		const read = await readAuthoredEntityKeys(fakeWorld(true), ["one", "two", "new"], () => async (sql) => {
			sent.push(sql);
			return rows();
		});
		expect(sent).toEqual(["SELECT * FROM raw_manifest_authored_entity"]);
		expect(read).toEqual({ available: true, keys: { one: ["one/a"], two: ["two/a"], new: [] } });
	});

	it("without publisher access, treats bundles the world does not list as empty", async () => {
		const query = () => { throw new Error("must not query"); };
		expect(await readAuthoredEntityKeys(fakeWorld(false, ["other"]), ["one"], query))
			.toEqual({ available: true, keys: { one: [] } });
		expect(await readAuthoredEntityKeys(fakeWorld(false, ["one"]), ["one"], query))
			.toEqual({ available: false, reason: "reading authored entities needs publisher access" });
		// No catalog in the cache: the world's content is unknown.
		expect(await readAuthoredEntityKeys(fakeWorld(false), ["one"], query)).toMatchObject({ available: false });
	});

	it("reports a failed publisher read unless no asked bundle exists", async () => {
		const failing = () => async () => { throw new Error("publisher SQL refused: HTTP 403"); };
		expect(await readAuthoredEntityKeys(fakeWorld(true, ["one"]), ["one"], failing))
			.toEqual({ available: false, reason: "publisher SQL refused: HTTP 403" });
		expect(await readAuthoredEntityKeys(fakeWorld(true, []), ["one"], failing))
			.toEqual({ available: true, keys: { one: [] } });
	});
});
