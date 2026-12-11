// `sk seed` loads compiled world manifests into a running world. These tests
// run it against a fake connection: the command surface through `runCli` with
// a fake seed target. The reducer/observed-verdict seam lives in session tests.
// No node, no network.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AuthoredEntityKeysRead } from "@spellkave/host";
import type { ManifestApplyResult } from "@spellkave/world-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EXIT_IN_WORLD, EXIT_OK, EXIT_USAGE, runCli } from "../cli.ts";
import {
	applySeedRoots,
	type ConnectSeed,
	flattenSeedRoot,
	type SeedTarget,
	parseSeedArgs,
	SEED_ENTITIES_MISSING,
	SEED_LOSS_CHECK_UNAVAILABLE,
} from "../seed.ts";
import { collect } from "./helpers.ts";

const CATALOG_DIR = fileURLToPath(new URL("./fixtures/catalog", import.meta.url));
const MAPPED = fileURLToPath(new URL("./fixtures/mapped/manifest.toml", import.meta.url));

interface FakeWorld {
	connectSeed: ConnectSeed;
	/** Each connection request, as the command resolved it. */
	connections: Array<{ url: string; db: string; token?: string }>;
	/** Each manifest text sent, in order. */
	applied: string[];
	labels: string[];
	tolerate: boolean[];
	/** Each authored-entity read, by the bundles it asked for. */
	reads: string[][];
	closed: number;
}

/** `held` is what the world holds as authored entity keys per bundle, or a failed read. */
function fakeWorld(
	verdicts: ManifestApplyResult[] = [],
	/** `unavailable`/`rejects` apply to every read, or only to reads that ask for `only`. */
	held: Array<[bundle: string, keys: string[]]> | { unavailable?: string; rejects?: string; only?: string } = [],
): FakeWorld {
	const world: FakeWorld = {
		connections: [],
		applied: [],
		labels: [],
		tolerate: [],
		reads: [],
		closed: 0,
		connectSeed: async (resolved) => {
			world.connections.push(resolved);
			return {
				applyWorldManifest: async (toml, options) => {
					world.applied.push(toml);
					world.labels.push(options.label);
					world.tolerate.push(options.tolerateAlreadyApplied);
					return verdicts.shift() ?? { ok: true, digest: `digest-${world.applied.length}` };
				},
				readAuthoredEntityKeys: async (bundleIds): Promise<AuthoredEntityKeysRead> => {
					world.reads.push([...bundleIds]);
					if (!Array.isArray(held)) {
						if (held.only !== undefined && !bundleIds.includes(held.only))
							return { available: true, keys: new Map(bundleIds.map((id) => [id, []])) };
						if (held.rejects !== undefined) throw new Error(held.rejects);
						return { available: false, reason: held.unavailable ?? "" };
					}
					const map = new Map(held);
					return { available: true, keys: new Map(bundleIds.map((id) => [id, map.get(id) ?? []])) };
				},
				close: () => {
					world.closed += 1;
				},
			};
		},
	};
	return world;
}

/** The human "Next:" hint after a seed run (hints are printed in human format only). */
async function nextHint(world: FakeWorld, argv: string[]): Promise<string> {
	const io = collect();
	await runCli(["--format", "human", ...argv], io.io, undefined, undefined, { connectSeed: world.connectSeed });
	const out = io.out.join("\n");
	return out.slice(out.indexOf("Next:"));
}

async function sk(world: FakeWorld | undefined, argv: string[]) {
	const io = collect();
	const refuseConnect: ConnectSeed = async () => {
		throw new Error("this test must not connect");
	};
	const code = await runCli(["--format", "jsonl", ...argv], io.io, undefined, undefined, {
		connectSeed: world?.connectSeed ?? refuseConnect,
	});
	const records = io.out.map((line) => JSON.parse(line) as Record<string, unknown>);
	return { code, records, result: records.at(-1) as Record<string, unknown>, err: io.err };
}

describe("sk seed", () => {
	const saved = { ...process.env };
	let dir: string;

	beforeEach(() => {
		process.env.SPELLKAVE_HOME = mkdtempSync(join(tmpdir(), "sk-seed-home-"));
		process.env.SPELLKAVE_URL = "http://127.0.0.1:4001";
		process.env.SPELLKAVE_DB = "spellkave-test";
		process.env.SPELLKAVE_CONNECT_TOKEN = "test-token";
		dir = mkdtempSync(join(tmpdir(), "sk-seed-"));
	});

	afterEach(() => {
		for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
		Object.assign(process.env, saved);
		rmSync(dir, { recursive: true, force: true });
	});

	it("sends each root with its includes as one manifest, in the order given", async () => {
		const world = fakeWorld();
		const { code, records, result } = await sk(world, ["seed", CATALOG_DIR, MAPPED]);

		expect(code).toBe(EXIT_OK);
		expect(world.connections).toEqual([
			{ url: "http://127.0.0.1:4001", db: "spellkave-test", token: "test-token" },
		]);
		expect(world.applied).toHaveLength(2);
		// The directory root resolves to its manifest.toml; the include's rows follow the root.
		const catalog = world.applied[0] as string;
		expect(catalog.startsWith("#:schema")).toBe(true);
		expect(catalog.indexOf('bundle_id = "demo"')).toBeLessThan(
			catalog.indexOf('entity_def_id = "demo/torch"'),
		);
		expect(world.applied[1]).toContain('place_graph_id = "mapped/hub"');
		expect(world.labels).toEqual([`sk seed ${CATALOG_DIR}`, `sk seed ${MAPPED}`]);
		expect(world.tolerate).toEqual([false, false]);
		expect(world.closed).toBe(1);

		expect(records).toHaveLength(3);
		expect(records[0]).toMatchObject({
			kind: "seed_root",
			root: CATALOG_DIR,
			includes: 1,
			status: "applied",
			digest: "digest-1",
			bytes: Buffer.byteLength(catalog, "utf8"),
		});
		expect(records[1]).toMatchObject({ kind: "seed_root", root: MAPPED, includes: 0 });
		expect(result).toEqual({
			kind: "seed_result",
			ok: true,
			db: "spellkave-test",
			roots: 2,
			applied: 2,
			already_applied: 0,
		});
	});

	it("never prints the connection token", async () => {
		const { records, err } = await sk(fakeWorld(), ["seed", CATALOG_DIR]);
		expect(JSON.stringify(records) + err.join("\n")).not.toContain("test-token");
	});

	it("stops at the first refused root, reports the server code and exits 2", async () => {
		const world = fakeWorld([
			{
				ok: false,
				detail: "MF-APPLY-044: sender may not apply a world manifest",
				outcome: {
					applyId: "7",
					digest: "",
					code: "MF-APPLY-044",
					message: "sender may not apply a world manifest",
				},
			},
		]);
		const { code, records, result } = await sk(world, ["seed", CATALOG_DIR, MAPPED]);

		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.applied).toHaveLength(1);
		expect(world.closed).toBe(1);
		expect(records[0]).toMatchObject({
			kind: "seed_root",
			root: CATALOG_DIR,
			status: "failed",
			code: "MF-APPLY-044",
			detail: "MF-APPLY-044: sender may not apply a world manifest",
		});
		expect(result).toMatchObject({ kind: "seed_result", ok: false, roots: 2, applied: 0 });
	});

	it("counts an already sealed root as success only with --tolerate-applied", async () => {
		const world = fakeWorld([{ ok: true, alreadyApplied: true }]);
		const { code, records, result } = await sk(world, [
			"seed",
			CATALOG_DIR,
			MAPPED,
			"--tolerate-applied",
		]);

		expect(code).toBe(EXIT_OK);
		expect(world.tolerate).toEqual([true, true]);
		expect(records[0]).toMatchObject({ root: CATALOG_DIR, status: "already_applied" });
		expect(records[1]).toMatchObject({ root: MAPPED, status: "applied" });
		expect(result).toMatchObject({ ok: true, applied: 1, already_applied: 1 });
	});

	it("--dry-run reads and hashes every root and connects to nothing", async () => {
		const { code, records, result } = await sk(undefined, ["seed", CATALOG_DIR, "--dry-run"]);

		expect(code).toBe(EXIT_OK);
		expect(records[0]).toMatchObject({ kind: "seed_root", root: CATALOG_DIR, status: "planned" });
		expect(records[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(result).toEqual({ kind: "seed_result", ok: true, dry_run: true, roots: 1 });
	});

	it("reads every root before connecting: a missing include applies nothing", async () => {
		mkdirSync(join(dir, "broken"));
		writeFileSync(
			join(dir, "broken", "manifest.toml"),
			'#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0"\n\n' +
				'[[bundles]]\nbundle_id = "broken"\ndisplay_name = "Broken"\nauthor = "Spellkave"\nversion = "1.0.0"\n\n' +
				'[[include]]\npath = "absent.toml"\n',
		);
		const world = fakeWorld();
		const { code, result } = await sk(world, ["seed", CATALOG_DIR, join(dir, "broken")]);

		expect(code).toBe(EXIT_USAGE);
		expect(world.connections).toHaveLength(0);
		expect(result).toMatchObject({ kind: "error", scope: "usage" });
		expect(String(result.message)).toContain("absent.toml");
	});

	it("rejects a missing root, no roots and an unknown flag as usage errors", async () => {
		for (const argv of [
			["seed", join(dir, "nowhere")],
			["seed"],
			["seed", CATALOG_DIR, "--force"],
		]) {
			const world = fakeWorld();
			const { code, result } = await sk(world, argv);
			expect(code, argv.join(" ")).toBe(EXIT_USAGE);
			expect(result).toMatchObject({ kind: "error", scope: "usage" });
			expect(world.connections).toHaveLength(0);
		}
	});

	it("reports a failed connection as an infrastructure error", async () => {
		const io = collect();
		const code = await runCli(["--format", "jsonl", "seed", CATALOG_DIR], io.io, undefined, undefined, {
			connectSeed: async () => {
				throw new Error("connection refused");
			},
		});
		expect(code).toBe(EXIT_USAGE);
		expect(JSON.parse(io.out.at(-1) as string)).toMatchObject({
			kind: "error",
			scope: "infra",
			message: "connection refused",
		});
	});

	it("is listed and explained by sk help", async () => {
		const io = collect();
		expect(await runCli(["help", "seed"], io.io)).toBe(EXIT_OK);
		const text = io.out.join("\n");
		expect(text).toContain("sk seed <root>...");
		expect(text).toContain("--tolerate-applied");
		expect(text).toContain("--dry-run");
		expect(text).toContain("--replace");
	});
});

const SCHEMA = '#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0"\n\n';
const header = (id: string) => `[[bundles]]\nbundle_id = "${id}"\ndisplay_name = "${id}"\nauthor = "SDK tests"\nversion = "1.0.0"\n\n`;
/** An entity row whose bundle is given apart from its key, so keys carry no bundle prefix. */
const entity = (bundle: string, key: string) =>
	`[[entities]]\nbundle_id = "${bundle}"\nentity_def_id = ""\nentity_key = "${key}"\nkind = "item"\n` +
	`name = "${key}"\nowned_by_entity_key = ""\nplace_node_id = "room"\nquantity = 1\n\n`;

function writeRoot(dir: string, name: string, body: string): string {
	const path = join(dir, `${name}.toml`);
	writeFileSync(path, SCHEMA + body);
	return path;
}

describe("sk seed refuses a root that would delete entities", () => {
	const saved = { ...process.env };
	let dir: string;

	beforeEach(() => {
		process.env.SPELLKAVE_HOME = mkdtempSync(join(tmpdir(), "sk-seed-home-"));
		process.env.SPELLKAVE_URL = "http://127.0.0.1:4001";
		process.env.SPELLKAVE_DB = "spellkave-test";
		process.env.SPELLKAVE_CONNECT_TOKEN = "test-token";
		dir = mkdtempSync(join(tmpdir(), "sk-seed-"));
	});

	afterEach(() => {
		for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
		Object.assign(process.env, saved);
		rmSync(dir, { recursive: true, force: true });
	});

	it("applies when the world holds nothing for the root's bundle", async () => {
		const world = fakeWorld();
		const root = writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a"));
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_OK);
		expect(world.reads).toEqual([["scratch"]]);
		expect(world.applied).toHaveLength(1);
		expect(records[0]).toMatchObject({ status: "applied" });
	});

	it("applies when the root lists every entity the world holds", async () => {
		const world = fakeWorld([], [["scratch", ["a", "b"]]]);
		const root = writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a") + entity("scratch", "b") + entity("scratch", "new"));
		const { code } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_OK);
		expect(world.applied).toHaveLength(1);
	});

	it("refuses a root that misses an entity, sends nothing for it and stops", async () => {
		const world = fakeWorld([], [["scratch", ["a", "b", "c", "d", "e", "f", "g"]]]);
		const partial = writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a"));
		const { code, records, result, err } = await sk(world, ["seed", CATALOG_DIR, partial, MAPPED]);

		expect(code).toBe(EXIT_IN_WORLD);
		// The first root went out; the refused root and the root after it did not.
		expect(world.applied).toHaveLength(1);
		expect(world.closed).toBe(1);
		expect(records).toHaveLength(3);
		expect(records[0]).toMatchObject({ root: CATALOG_DIR, status: "applied" });
		expect(records[1]).toMatchObject({ kind: "seed_root", root: partial, status: "failed", code: SEED_ENTITIES_MISSING });
		const detail = String(records[1]?.detail);
		expect(detail).toContain('bundle "scratch": 6 entities (b, c, d, e, f and 1 more)');
		expect(detail).toContain("--replace");
		expect(detail).toContain("Nothing was sent for this root.");
		expect(detail).toContain("Earlier roots in this run stay applied.");
		expect(result).toMatchObject({ kind: "seed_result", ok: false, roots: 3, applied: 1 });
		expect(err.join("\n")).toContain("--replace");
		// The first root was sealed in this run, so the rerun needs --tolerate-applied.
		const hint = await nextHint(fakeWorld([], [["scratch", ["a", "b"]]]), ["seed", CATALOG_DIR, partial]);
		expect(hint).toContain("add the listed entities");
		expect(hint).toContain("sk seed <roots...> --tolerate-applied --replace");
		// A root that was already sealed before this run is refused on a rerun without the flag too.
		const before = await nextHint(fakeWorld([{ ok: true, alreadyApplied: true }], [["scratch", ["a", "b"]]]),
			["seed", CATALOG_DIR, partial, "--tolerate-applied"]);
		expect(before).toContain("sk seed <roots...> --tolerate-applied --replace");
		const alone = await nextHint(fakeWorld([], [["scratch", ["a", "b"]]]), ["seed", partial]);
		expect(alone).toContain("sk seed <roots...> --replace");
		expect(alone).not.toContain("--tolerate-applied");
	});

	it("checks a root without a bundle header through the bundle_id of its rows", async () => {
		const world = fakeWorld([], [["one", ["kept", "lost"]]]);
		const root = writeRoot(dir, "headless", entity("one", "kept"));
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.reads).toEqual([["one"]]);
		expect(world.applied).toHaveLength(0);
		expect(String(records[0]?.detail)).toContain('bundle "one": 1 entity (lost)');
	});

	it("checks a bundle named only by a row, beside an unrelated header", async () => {
		const world = fakeWorld([], [["one", ["kept", "lost"]]]);
		const root = writeRoot(dir, "mixed", header("two") + entity("one", "kept"));
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.reads[0]?.sort()).toEqual(["one", "two"]);
		expect(String(records[0]?.detail)).toContain('bundle "one": 1 entity (lost)');
	});

	it("keeps an entity only when the root lists it under the same bundle", async () => {
		const world = fakeWorld([], [["one", ["chest"]]]);
		const root = writeRoot(dir, "moved", header("one") + header("two") + entity("two", "chest"));
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.applied).toHaveLength(0);
		const detail = String(records[0]?.detail);
		expect(detail).toContain('bundle "one": 1 entity (chest)');
		expect(detail).not.toContain('bundle "two"');
	});

	it("checks every bundle of a root and names only the one that would lose entities", async () => {
		// Entity keys are unique across the root, as the validator requires.
		const held: Array<[string, string[]]> = [["one", ["p"]], ["two", ["q", "r"]]];
		const world = fakeWorld([], held);
		const root = writeRoot(dir, "pair", header("one") + header("two") + entity("one", "p") + entity("two", "q"));
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.reads).toEqual([["one", "two"]]);
		const detail = String(records[0]?.detail);
		expect(detail).toContain('bundle "two": 1 entity (r)');
		expect(detail).not.toContain('bundle "one"');

		const complete = fakeWorld([], held);
		const full = writeRoot(dir, "full", header("one") + header("two") + entity("one", "p") + entity("two", "q") + entity("two", "r"));
		expect((await sk(complete, ["seed", full])).code).toBe(EXIT_OK);
		expect(complete.applied).toHaveLength(1);
	});

	it("handles bundles named like object members", async () => {
		const world = fakeWorld([], [["constructor", ["a"]], ["__proto__", ["b"]]]);
		const root = writeRoot(dir, "odd", header("constructor") + header("__proto__") + entity("constructor", "a"));
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		const detail = String(records[0]?.detail);
		expect(detail).toContain('bundle "__proto__": 1 entity (b)');
		expect(detail).not.toContain('bundle "constructor"');
	});

	it("reads a valid root that a strict JavaScript TOML parser would reject", async () => {
		const world = fakeWorld();
		const bigInteger =
			'[[object_state]]\nbundle_id = "scratch"\nentity_key = "a"\nexpires_at_tick = 0\n' +
			'source_template_id = "t"\nstate_id = "s"\nvalue_bool = true\nvalue_int = 9007199254740993\n\n';
		const root = writeRoot(dir, "big", header("scratch") + entity("scratch", "a") + bigInteger);
		const { code } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_OK);
		expect(world.applied).toHaveLength(1);
	});

	it("--replace skips the check and seeds as before", async () => {
		const world = fakeWorld([], [["scratch", ["a", "b"]]]);
		const partial = writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a"));
		const { code, records } = await sk(world, ["seed", partial, "--replace"]);
		expect(code).toBe(EXIT_OK);
		expect(world.reads).toEqual([]);
		expect(world.applied).toHaveLength(1);
		expect(records[0]).toMatchObject({ status: "applied" });
	});

	it("refuses when the world's entities cannot be read, and says how to skip the check", async () => {
		const world = fakeWorld([], { unavailable: "reading authored entities needs publisher access" });
		const root = writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a"));
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.applied).toHaveLength(0);
		expect(records[0]).toMatchObject({ status: "failed", code: SEED_LOSS_CHECK_UNAVAILABLE });
		expect(String(records[0]?.detail)).toContain("needs publisher access");
		expect(String(records[0]?.detail)).toContain("--replace");
		expect(String(records[0]?.detail)).not.toContain("Earlier roots");
		const hint = await nextHint(fakeWorld([], { unavailable: "publisher SQL refused: HTTP 403" }), ["seed", root]);
		expect(hint).toContain("as the publisher");
		expect(hint).toContain("--replace");
		expect(hint).not.toContain("--tolerate-applied");
		expect(hint).not.toContain("add the listed entities");
		const later = await nextHint(fakeWorld([], { unavailable: "publisher SQL refused: HTTP 403", only: "scratch" }), ["seed", CATALOG_DIR, root]);
		expect(later).toContain("as the publisher");
		expect(later).toContain("sk seed <roots...> --tolerate-applied --replace");
	});

	it("turns a read that fails outright into the same refusal record", async () => {
		const world = fakeWorld([], { rejects: "SQL failed" });
		const root = writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a"));
		const { code, records, result } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.applied).toHaveLength(0);
		expect(records[0]).toMatchObject({ kind: "seed_root", status: "failed", code: SEED_LOSS_CHECK_UNAVAILABLE });
		expect(String(records[0]?.detail)).toContain("SQL failed");
		expect(result).toMatchObject({ kind: "seed_result", ok: false, roots: 1, applied: 0 });
	});
});

describe("applySeedRoots cancellation", () => {
	it("ends promptly as aborted when cancelled while the read is pending", async () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-seed-"));
		try {
			const flat = await flattenSeedRoot(writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a")));
			const controller = new AbortController();
			let started!: () => void;
			const reading = new Promise<void>((resolve) => { started = resolve; });
			const apply = vi.fn();
			const target: SeedTarget = {
				applyWorldManifest: apply,
				// Never settles: only the abort can end the wait.
				readAuthoredEntityKeys: () => { started(); return new Promise<never>(() => {}); },
				close: () => {},
			};
			const records: unknown[] = [];
			const running = applySeedRoots(target, [flat], {
				tolerateApplied: false, signal: controller.signal, onRoot: (record) => records.push(record),
			});
			await reading;
			controller.abort();
			await expect(running).rejects.toMatchObject({ name: "AbortError" });
			expect(records).toEqual([]);
			expect(apply).not.toHaveBeenCalled();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("leaves no unhandled rejection when the read aborts and rejects at once", async () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-seed-"));
		const unhandled: unknown[] = [];
		const onUnhandled = (reason: unknown) => unhandled.push(reason);
		process.on("unhandledRejection", onUnhandled);
		try {
			const flat = await flattenSeedRoot(writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a")));
			const controller = new AbortController();
			const apply = vi.fn();
			const target: SeedTarget = {
				applyWorldManifest: apply,
				readAuthoredEntityKeys: () => {
					controller.abort();
					return Promise.reject(new Error("read failed"));
				},
				close: () => {},
			};
			await expect(applySeedRoots(target, [flat], { tolerateApplied: false, signal: controller.signal }))
				.rejects.toBeDefined();
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(unhandled).toEqual([]);
			expect(apply).not.toHaveBeenCalled();
		} finally {
			process.off("unhandledRejection", onUnhandled);
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("ends as aborted, not as a refusal, when cancelled during the entity read", async () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-seed-"));
		try {
			const flat = await flattenSeedRoot(writeRoot(dir, "scratch", header("scratch") + entity("scratch", "a")));
			const controller = new AbortController();
			let finish!: (read: AuthoredEntityKeysRead) => void;
			const apply = vi.fn();
			const target: SeedTarget = {
				applyWorldManifest: apply,
				readAuthoredEntityKeys: (_ids, options) => {
					expect(options?.signal).toBe(controller.signal);
					controller.abort();
					return new Promise((resolve) => { finish = resolve; });
				},
				close: () => {},
			};
			const records: unknown[] = [];
			await expect(applySeedRoots(target, [flat], {
				tolerateApplied: false, signal: controller.signal, onRoot: (record) => records.push(record),
			})).rejects.toMatchObject({ name: "AbortError" });
			finish({ available: false, reason: "late" });
			expect(records).toEqual([]);
			expect(apply).not.toHaveBeenCalled();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("flattenSeedRoot", () => {
	it("accepts a directory or a manifest file and yields the same text", async () => {
		const fromDir = await flattenSeedRoot(CATALOG_DIR);
		const fromFile = await flattenSeedRoot(join(CATALOG_DIR, "manifest.toml"));
		expect(fromDir.toml).toBe(fromFile.toml);
		expect(fromDir.manifestPath).toBe(join(CATALOG_DIR, "manifest.toml"));
		expect(fromDir.includes).toEqual(["rows.toml"]);
		expect(fromDir.bytes).toBe(Buffer.byteLength(fromDir.toml, "utf8"));
	});
});

describe("parseSeedArgs", () => {
	it("keeps root order and reads both flags anywhere", () => {
		expect(parseSeedArgs(["--dry-run", "a", "b", "--tolerate-applied"])).toEqual({
			roots: ["a", "b"],
			dryRun: true,
			tolerateApplied: true,
			replace: false,
		});
		expect(parseSeedArgs(["a", "--replace"]).replace).toBe(true);
	});
});
