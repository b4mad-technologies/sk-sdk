import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectManifest } from "@spellkave/world-manifest";
import { createLiveAuthorTarget } from "@spellkave/host/authoring";
import { afterEach, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

// Public sk-content First Cell manifest at e7b498b70a54fe6d04ce0e02d93545f9f8bf8908.
// This copy keeps the reader's offline commands reproducible without network access.
const manifestPath = fileURLToPath(new URL("./fixtures/first-cell-scene.toml", import.meta.url));
const guide = readFileSync(new URL("../../../spellkave-author-tools/docs/empty-player-scene.md", import.meta.url), "utf8");

afterEach(() => vi.unstubAllEnvs());

it.each(["empty", "populated", "incomplete"])("executes the owner's documented fallback with unavailable instance reads (%s)", async state => {
	const home = mkdtempSync(join(tmpdir(), "sk-owner-diagnosis-"));
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPELLKAVE_URL", "http://offline.invalid");
	vi.stubEnv("SPELLKAVE_DB", "fixture");
	const scratch = mkdtempSync(join(tmpdir(), "sk-owner-inventory-"));
	const target = createLiveAuthorTarget({ db: {
		actor: { iter: () => state === "empty" ? [] : [{ actorId: 7n, currentBody: 41n, name: "Cell" }] },
		entity: { iter: () => state === "empty" ? [] : [{ entityId: 41n, kind: "player" }] },
		manifest_authored_entity: { iter: () => state === "empty" ? [] : [{ entityId: 41n, manifestKey: "first_cell:first_cell/cell", bundleId: "first_cell" }] },
		manifest_authored_entity_coverage: { iter: () => [{ status: state === "incomplete" ? "incomplete" : "complete", projectionVersion: 1 }] },
	}, readsAsPublisher: () => false, readsAsWorldAdmin: () => true });
	const get = vi.fn(() => ({ ok: false as const, code: "reader_unavailable" as const, message: "Instance reader unavailable" }));
	const connect = async () => ({ target, readInstance: { get, describe: get }, readsAsPublisher: false, connectedIdentity: "owner", close() {} });
	try {
		for (const kind of ["actors", "entity_tag", "actor_spatial_locations"]) {
			const capture = collect();
			expect(await runCli(["--workspace", scratch, "--format", "json", "--live", "get", kind], capture.io, connect), capture.err.join("\n")).toBe(2);
			expect(JSON.parse(capture.out[0]!)).toMatchObject({ ok: false, code: "reader_unavailable" });
		}
		// Execute the copyable command with its profile supplied by the injected owner connection.
		const command = guide.match(/^sk --format json --live --profile <author-profile> --workspace "\$SCRATCH" query .+$/m)?.[0];
		expect(command).toBeDefined();
		const args = command!.replace("sk ", "").replace("--profile <author-profile> ", "").replace('"$SCRATCH"', scratch).split(" ")
			.map(arg => arg.startsWith("'") ? arg.slice(1, -1) : arg);
		const capture = collect();
		expect(await runCli(args, capture.io, connect), [...capture.out, ...capture.err].join("\n")).toBe(state === "incomplete" ? 2 : 0);
		const details = JSON.parse(capture.out[0]!).details;
		if (state === "incomplete") {
			expect(details).toMatchObject({ ok: false, reason: "reader_unavailable", read_coverage: { unavailable_kinds: ["actors"] } });
			expect(details).not.toHaveProperty("items");
			expect(details.read_coverage.row_counts).not.toHaveProperty("actors");
		} else {
			expect(details).toMatchObject({ source: "workspace+live", read_coverage: {
				scope: "caller", readable_kinds: ["actors"], unavailable_kinds: [], row_counts: { actors: state === "empty" ? 0 : 1 },
			} });
			expect(details.items).toEqual(state === "empty" ? [] : [expect.objectContaining({ id: "first_cell/cell", actor_id: "7", current_body: "41" })]);
		}
		// Flat query cannot supply the missing tag/position evidence.
		for (const kind of ["entity_tag", "actor_spatial_locations"]) {
			const invalid = collect();
			expect(await runCli(["--workspace", scratch, "--format", "json", "--live", "query", "--source", "live", "--kind", kind], invalid.io, connect)).toBe(kind === "entity_tag" ? 2 : 1);
			if (kind === "entity_tag") {
				expect(JSON.parse(invalid.out[0]!).details).toMatchObject({ ok: false, reason: "reader_unavailable",
					read_coverage: { readable_kinds: [], unavailable_kinds: ["entity_tag"] } });
			} else {
				expect([...invalid.out, ...invalid.err].join("\n")).toMatch(/Unknown kind|unknown kind/);
			}
		}
	} finally {
		rmSync(scratch, { recursive: true, force: true });
		rmSync(home, { recursive: true, force: true });
	}
});

it("executes the diagnosis guide's offline manifest commands against its public First Cell input", async () => {
	const commands = [...guide.matchAll(/^sk --format json (validate|inspect) <manifest\.toml> --bundle$/gm)];
	expect(commands.map(match => match[1])).toEqual(["validate", "inspect"]);
	for (const [, command] of commands) {
		const capture = collect();
		expect(await runCli(["--no-target", "--format", "json", command!, manifestPath, "--bundle"], capture.io)).toBe(0);
		const result = JSON.parse(capture.out[0]!);
		if (command === "validate") {
			expect(result).toMatchObject({ kind: "validate_result", valid: true, diagnostics: [] });
		} else {
			expect(result).toMatchObject({ kind: "inspect_result", bundleIds: ["first_cell"],
				rowKinds: { entities: 1, actors: 1, entity_tag: 1, actor_spatial_locations: 1, place_nodes: 1, place_edges: 0 } });
		}
	}
	const toml = readFileSync(manifestPath, "utf8");
	expect(createHash("sha256").update(toml).digest("hex")).toBe("eed0f1c416749c92c2ed1bbac718520f9d87a8af5c1e374ea30d45cda74da4c9");
	const manifest = inspectManifest(toml).manifest as Record<string, Record<string, unknown>[]>;
	const entity = manifest.entities![0]!;
	expect(manifest.actors).toEqual([expect.objectContaining({ entity_key: entity.entity_key })]);
	expect(manifest.actor_spatial_locations).toEqual([expect.objectContaining({
		entity_key: entity.entity_key, place_node_id: entity.place_node_id,
	})]);
	expect(manifest.entity_tag).toEqual([expect.objectContaining({ entity_key: entity.entity_key, tag: "srd.player_character" })]);
	expect(manifest.bundles).toEqual([expect.objectContaining({ depends_on: [] })]);
	expect(manifest.object_state).toEqual([expect.objectContaining({ state_id: "first_cell/energy", value_int: 0 })]);
	expect(manifest.actor_identities ?? []).toEqual([]);
});
