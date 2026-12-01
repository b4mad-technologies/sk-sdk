import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("ships current JSON Schemas and field documentation", () => {
	execFileSync(process.execPath, ["--import", "tsx", "scripts/generate-contract-schemas.ts", "--check"], {
		cwd: fileURLToPath(new URL("../../../../", import.meta.url)),
	});
});

it("preserves each server source for merged target tags", () => {
	const schema = JSON.parse(readFileSync(new URL(
		"../../../spellkave-tool-contracts/schemas/manipulation-target-row.json",
		import.meta.url,
	), "utf8"));
	expect(schema.properties.tags["x-source"]).toBe("derived");
	expect(schema.properties.tags.items["x-source"]).toEqual([
		"server:visible_entity_tag.tag",
		"server:entity_definition_tag.tag",
	]);
});
