import { fileURLToPath } from "node:url";
import { generatedFiles } from "../../../scripts/generate-contract-schemas.ts";
import { type BreakingChange, compareSchemaNode } from "../src/contract-guard.ts";
import { readSchemaFilesAtCommit } from "./git-baseline.ts";

const directory = "packages/spellkave-world-events/schemas";
const schemas = ["world-event", "act-player-result"];
const root = fileURLToPath(new URL("../../..", import.meta.url));

interface Variant extends Record<string, unknown> {
	properties: { kind: { const: string } };
}

function variants(json: string): Map<string, Variant> {
	const schema = JSON.parse(json) as { oneOf: Variant[] };
	return new Map(schema.oneOf.map((variant) => [variant.properties.kind.const, variant]));
}

export function computeSharedSchemaChanges(baseCommit: string): BreakingChange[] {
	const paths = schemas.map((name) => `${directory}/${name}.json`);
	const baseline = readSchemaFilesAtCommit(baseCommit, root, paths);
	const live = generatedFiles();
	const changes: BreakingChange[] = [];
	for (const [index, path] of paths.entries()) {
		const previous = baseline.get(path);
		if (previous == null) continue;
		const current = live.get(path);
		if (current === undefined) throw new Error(`Missing live schema ${path}`);
		const currentVariants = variants(current);
		for (const [kind, oldVariant] of variants(previous)) {
			const newVariant = currentVariants.get(kind);
			const tool = schemas[index]!;
			if (newVariant === undefined) {
				changes.push({ tool, field: kind, description: "variant removed", from: kind, to: null });
			} else {
				compareSchemaNode(tool, kind, oldVariant, newVariant, changes);
			}
		}
	}
	return changes;
}
