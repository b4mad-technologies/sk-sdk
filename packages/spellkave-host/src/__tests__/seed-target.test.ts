import { snapshotDbFromRows, catalogueRefusal, type FixtureRow } from "@spellkave/world-client/testing";
import { createPublisherSqlReader } from "@spellkave/world-client";
const sqlStub = vi.hoisted(() => ({ on: false }));
vi.mock("@spellkave/world-client", async (original) => {
	const actual = await original<typeof import("@spellkave/world-client")>();
	return {
		...actual,
		subscribeLiveManifestApplyWait: async () => {},
		// The real reader unless a test turns the stub on; the port test counts its calls.
		createPublisherSqlReader: vi.fn((args: Parameters<typeof actual.createPublisherSqlReader>[0]) =>
			!sqlStub.on ? actual.createPublisherSqlReader(args)
				: async () => Object.defineProperty([], "columns", { value: ["manifest_key", "bundle_id", "entity_id"] })),
	};
});
import { describe, expect, it, vi } from "vitest";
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

// The loss check's read: one publisher SQL statement, nothing else counts as a read.
describe("readAuthoredEntityKeys", () => {
	function fakeWorld(publisher: boolean): WorldBinding {
		return { session: { readsAsPublisher: publisher }, snapshot: () => ({}) } as unknown as WorldBinding;
	}
	const COLUMNS = ["manifest_key", "bundle_id", "entity_id"];
	/** A decoded answer as the world client returns it: rows plus the schema's column names. */
	const answer = (rows: Record<string, unknown>[], columns = COLUMNS) =>
		Object.defineProperty([...rows], "columns", { value: columns, enumerable: false }) as Record<string, unknown>[] & { columns: string[] };
	const reply = (rows: Record<string, unknown>[], columns = COLUMNS) => () => async () => answer(rows, columns);
	/** The read as the seed port makes it, on a world URL without a path. */
	const readKeys = (world: WorldBinding, ids: string[], query: Parameters<typeof readAuthoredEntityKeys>[2], options: { url?: string; signal?: AbortSignal } = {}) =>
		readAuthoredEntityKeys(world, ids, query, { url: "http://127.0.0.1:3000", ...options });

	it("groups the publisher's authored keys by the asked bundles", async () => {
		const sent: string[] = [];
		const read = await readKeys(fakeWorld(true), ["one", "two", "new"], () => async (sql) => {
			sent.push(sql);
			return answer([
				{ manifest_key: "one:chest", bundle_id: "one", entity_id: 1n },
				{ manifest_key: "two:one/chest", bundle_id: "two", entity_id: 2n },
				{ manifest_key: "other:x", bundle_id: "other", entity_id: 3n },
			]);
		});
		expect(sent).toEqual(["SELECT * FROM raw_manifest_authored_entity"]);
		expect(read).toEqual({ available: true, keys: new Map([["one", ["chest"]], ["two", ["one/chest"]], ["new", []]]) });
	});

	it("strips the row's own bundle id, which may contain ':'", async () => {
		const read = await readKeys(fakeWorld(true), ["a:b"], reply([
			{ manifest_key: "a:b:chest", bundle_id: "a:b", entity_id: 1n },
			{ manifest_key: "a:b:c", bundle_id: "a", entity_id: 2n },
		]));
		expect(read).toEqual({ available: true, keys: new Map([["a:b", ["chest"]]]) });
	});

	it("handles bundles named like object members", async () => {
		const read = await readKeys(fakeWorld(true), ["__proto__"], reply([
			{ manifest_key: "constructor:a", bundle_id: "constructor", entity_id: 1n },
			{ manifest_key: "__proto__:b", bundle_id: "__proto__", entity_id: 2n },
		]));
		expect(read).toEqual({ available: true, keys: new Map([["__proto__", ["b"]]]) });
	});

	it("is unavailable without publisher access, on a failed read and on rows without the expected columns", async () => {
		const never = () => { throw new Error("must not query"); };
		expect(await readKeys(fakeWorld(false), ["one"], never))
			.toEqual({ available: false, reason: "reading authored entities needs publisher access" });
		const failing = () => async () => { throw new Error("publisher SQL refused: HTTP 403"); };
		expect(await readKeys(fakeWorld(true), ["one"], failing))
			.toEqual({ available: false, reason: "publisher SQL refused: HTTP 403" });
		expect(await readKeys(fakeWorld(true), ["one"], reply([{ key: "one:a" }], ["key"])))
			.toMatchObject({ available: false });
		expect(await readKeys(fakeWorld(true), ["one"], reply([{ manifest_key: "other:a", bundle_id: "one" }])))
			.toMatchObject({ available: false });
	});

	it("an empty successful read means nothing to lose", async () => {
		expect(await readKeys(fakeWorld(true), ["one"], reply([])))
			.toEqual({ available: true, keys: new Map([["one", []]]) });
	});

	it("is unavailable when an empty answer does not carry the expected columns", async () => {
		expect(await readKeys(fakeWorld(true), ["one"], reply([], ["wrong"])))
			.toMatchObject({ available: false });
		// A reader that does not report its schema cannot prove the shape either.
		expect(await readKeys(fakeWorld(true), ["one"], () => async () => []))
			.toMatchObject({ available: false });
		// The real decoder: HTTP 200, one wrong column, zero rows.
		const fetch = vi.fn().mockResolvedValue(new Response(
			'[{"schema":{"elements":[{"name":{"some":"wrong"},"algebraic_type":{"String":[]}}]},"rows":[]}]', { status: 200 }));
		const query = () => createPublisherSqlReader({ url: "http://node.test", db: "world", token: "t", fetch });
		expect(await readKeys(fakeWorld(true), ["one"], query)).toMatchObject({ available: false });
	});

	it("rejects with the abort reason instead of reporting a failed read", async () => {
		const controller = new AbortController();
		const query = () => async () => { controller.abort(); throw new Error("fetch aborted"); };
		await expect(readKeys(fakeWorld(true), ["one"], query, { signal: controller.signal }))
			.rejects.toMatchObject({ name: "AbortError" });
	});

	it("does not read when the world URL has a path prefix", async () => {
		const query = vi.fn(reply([]));
		for (const url of ["https://node.test/tenant/", "https://node.test/tenant"])
			expect(await readKeys(fakeWorld(true), ["one"], query, { url }))
				.toEqual({ available: false, reason: "the world URL has a path prefix; the entity check cannot be sure it reads the same world" });
		expect(query).not.toHaveBeenCalled();
		expect(await readKeys(fakeWorld(true), ["one"], query, { url: "wss://node.test/" })).toMatchObject({ available: true });
		expect(query).toHaveBeenCalledOnce();
	});

	it("takes values only from the exact manifest_key and bundle_id columns", async () => {
		const columns = ["manifest_key", "bundle_id", "manifestKey", "bundleId"];
		const row = { manifest_key: "demo:lost", bundle_id: "demo", manifestKey: "other:lost", bundleId: "other" };
		expect(await readKeys(fakeWorld(true), ["demo", "other"], reply([row], columns)))
			.toEqual({ available: true, keys: new Map([["demo", ["lost"]], ["other", []]]) });
		// A camel-case spelling alone is not the column.
		expect(await readKeys(fakeWorld(true), ["demo"], reply([{ manifestKey: "demo:lost", bundleId: "demo" }])))
			.toMatchObject({ available: false });
	});

	it("is unavailable when the answer names a column twice", async () => {
		// The decoder keeps the last of two same-named fields, which would hide the first pair.
		const columns = ["manifest_key", "bundle_id", "manifest_key", "bundle_id"];
		expect(await readKeys(fakeWorld(true), ["demo"], reply([{ manifest_key: "other:chest", bundle_id: "other" }], columns)))
			.toMatchObject({ available: false });
		expect(await readKeys(fakeWorld(true), ["demo"], reply([], columns))).toMatchObject({ available: false });
	});

	it("stops waiting promptly when aborted while the SQL request is pending", async () => {
		const controller = new AbortController();
		let started!: () => void;
		const pending = new Promise<void>((resolve) => { started = resolve; });
		const query = () => () => { started(); return new Promise<never>(() => {}); };
		const read = readKeys(fakeWorld(true), ["one"], query, { signal: controller.signal });
		await pending;
		controller.abort();
		await expect(read).rejects.toMatchObject({ name: "AbortError" });
	});
});

// Every way to build the port decides on the URL the read would actually use.
describe("createWorldSeedPort entity read", () => {
	function fakeWorld(url: string) {
		return {
			binding: { url, db: "world", identity: "a".repeat(64) }, generation: 1, signal: new AbortController().signal,
			session: { readsAsPublisher: true, authenticatedToken: "token", conn: {} },
			assertOpen: () => {}, run: <T>(work: () => Promise<T>) => work(), close: () => {},
		} as unknown as WorldBinding;
	}

	it("reads only on the exact root URL the connection was opened with", async () => {
		const { createWorldSeedPort } = await import("../world-manifest");
		const reader = vi.mocked(createPublisherSqlReader);
		reader.mockClear();
		sqlStub.on = true;
		try {
			// Without the opening URL nothing is read, even when the canonical binding URL looks like a root:
			// canonicalisation may have dropped a path the websocket still uses.
			const bare = await createWorldSeedPort(fakeWorld("https://gateway.test"));
			expect(await bare.readAuthoredEntityKeys(["one"])).toMatchObject({
				available: false, reason: expect.stringContaining("URL the world connection was opened with is unknown") });
			for (const url of ["https://node.test/tenant/", "https://node.test/tenant", "https://gateway.test//"]) {
				const port = await createWorldSeedPort(fakeWorld("https://node.test"), { url, token: "t" });
				expect(await port.readAuthoredEntityKeys(["one"]), url).toMatchObject({ available: false });
			}
			expect(reader).not.toHaveBeenCalled();
			const port = await createWorldSeedPort(fakeWorld("http://127.0.0.1:3000"), { url: "http://localhost:3000/", token: "t" });
			expect(await port.readAuthoredEntityKeys(["one"])).toEqual({ available: true, keys: new Map([["one", []]]) });
			expect(reader).toHaveBeenCalledOnce();
		} finally {
			sqlStub.on = false;
		}
	});
});
