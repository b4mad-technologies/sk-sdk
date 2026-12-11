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
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EXIT_IN_WORLD, EXIT_OK, EXIT_USAGE, runCli } from "../cli.ts";
import {
	type ConnectSeed,
	flattenSeedRoot,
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
	held: Record<string, string[]> | { unavailable: string } = {},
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
					if ("unavailable" in held) return { available: false, reason: held.unavailable as string };
					const map = held as Record<string, string[]>;
					return { available: true, keys: Object.fromEntries(bundleIds.map((id) => [id, map[id] ?? []])) };
				},
				close: () => {
					world.closed += 1;
				},
			};
		},
	};
	return world;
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

/** A root that names `bundles` and lists `entities` (each `bundle/name`). */
function writeRoot(dir: string, name: string, bundles: string[], entities: string[]): string {
	const path = join(dir, `${name}.toml`);
	writeFileSync(
		path,
		'#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0"\n\n' +
			bundles
				.map((id) => `[[bundles]]\nbundle_id = "${id}"\ndisplay_name = "${id}"\nauthor = "SDK tests"\nversion = "1.0.0"\n\n`)
				.join("") +
			entities
				.map((key) => `[[entities]]\nbundle_id = "${key.split("/")[0]}"\nentity_def_id = ""\nentity_key = "${key}"\nkind = "item"\n` +
					`name = "${key}"\nowned_by_entity_key = ""\nplace_node_id = "${key.split("/")[0]}/room"\nquantity = 1\n\n`)
				.join(""),
	);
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
		const root = writeRoot(dir, "scratch", ["scratch"], ["scratch/a"]);
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_OK);
		expect(world.reads).toEqual([["scratch"]]);
		expect(world.applied).toHaveLength(1);
		expect(records[0]).toMatchObject({ status: "applied" });
	});

	it("applies when the root lists every entity the world holds", async () => {
		const world = fakeWorld([], { scratch: ["scratch/a", "scratch/b"] });
		const root = writeRoot(dir, "scratch", ["scratch"], ["scratch/a", "scratch/b", "scratch/new"]);
		const { code } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_OK);
		expect(world.applied).toHaveLength(1);
	});

	it("refuses a root that misses an entity, sends nothing for it and stops", async () => {
		const held = ["a", "b", "c", "d", "e", "f", "g"].map((name) => `scratch/${name}`);
		const world = fakeWorld([], { scratch: held });
		const partial = writeRoot(dir, "scratch", ["scratch"], ["scratch/a"]);
		const { code, records, result, err } = await sk(world, ["seed", CATALOG_DIR, partial, MAPPED]);

		expect(code).toBe(EXIT_IN_WORLD);
		// The first root went out; the refused root and the root after it did not.
		expect(world.applied).toHaveLength(1);
		expect(world.closed).toBe(1);
		expect(records).toHaveLength(3);
		expect(records[0]).toMatchObject({ root: CATALOG_DIR, status: "applied" });
		expect(records[1]).toMatchObject({ kind: "seed_root", root: partial, status: "failed", code: SEED_ENTITIES_MISSING });
		const detail = String(records[1]?.detail);
		expect(detail).toContain('bundle "scratch": 6 entities');
		expect(detail).toContain("scratch/b, scratch/c, scratch/d, scratch/e, scratch/f and 1 more");
		expect(detail).not.toContain("scratch/g");
		expect(detail).toContain("--replace");
		expect(detail).toContain("Nothing was sent for this root.");
		expect(detail).toContain("Earlier roots in this run stay applied.");
		expect(result).toMatchObject({ kind: "seed_result", ok: false, roots: 3, applied: 1 });
		expect(err.join("\n")).toContain("--replace");
	});

	it("--replace skips the check and seeds as before", async () => {
		const world = fakeWorld([], { scratch: ["scratch/a", "scratch/b"] });
		const partial = writeRoot(dir, "scratch", ["scratch"], ["scratch/a"]);
		const { code, records } = await sk(world, ["seed", partial, "--replace"]);
		expect(code).toBe(EXIT_OK);
		expect(world.reads).toEqual([]);
		expect(world.applied).toHaveLength(1);
		expect(records[0]).toMatchObject({ status: "applied" });
	});

	it("refuses when the world's entities cannot be read, and says how to skip the check", async () => {
		const world = fakeWorld([], { unavailable: "reading authored entities needs publisher access" });
		const root = writeRoot(dir, "scratch", ["scratch"], ["scratch/a"]);
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.applied).toHaveLength(0);
		expect(records[0]).toMatchObject({ status: "failed", code: SEED_LOSS_CHECK_UNAVAILABLE });
		expect(String(records[0]?.detail)).toContain("needs publisher access");
		expect(String(records[0]?.detail)).toContain("--replace");
		expect(String(records[0]?.detail)).not.toContain("Earlier roots");
	});

	it("checks every bundle of a root and names only the one that would lose entities", async () => {
		const world = fakeWorld([], { one: ["one/a"], two: ["two/a", "two/b"] });
		const root = writeRoot(dir, "pair", ["one", "two"], ["one/a", "two/a"]);
		const { code, records } = await sk(world, ["seed", root]);
		expect(code).toBe(EXIT_IN_WORLD);
		expect(world.reads).toEqual([["one", "two"]]);
		expect(world.applied).toHaveLength(0);
		const detail = String(records[0]?.detail);
		expect(detail).toContain('bundle "two": 1 entity (two/b)');
		expect(detail).not.toContain('bundle "one"');

		const complete = fakeWorld([], { one: ["one/a"], two: ["two/a", "two/b"] });
		const full = writeRoot(dir, "full", ["one", "two"], ["one/a", "two/a", "two/b"]);
		expect((await sk(complete, ["seed", full])).code).toBe(EXIT_OK);
		expect(complete.applied).toHaveLength(1);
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
