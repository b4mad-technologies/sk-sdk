import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspectManifest } from "@spellkave/world-manifest";
import { expect, it } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

// Public sk-content First Cell manifest at e7b498b70a54fe6d04ce0e02d93545f9f8bf8908.
// This copy keeps the reader's offline commands reproducible without network access.
const manifestPath = fileURLToPath(new URL("./fixtures/first-cell-scene.toml", import.meta.url));
const guide = readFileSync(new URL("../../../spellkave-author-tools/docs/empty-player-scene.md", import.meta.url), "utf8");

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
