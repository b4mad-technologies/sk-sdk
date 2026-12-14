import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { EMPTY_WORLD_REWRITES, emptyWorldReference } from "../lib/empty-world-reference.ts";

const page = (id) => readFileSync(fileURLToPath(import.meta.resolve(`@spellkave/validate-wasm/docs/${id}.md`)), "utf8");
const pinned = ["manifest-format", "dsl-grammar"].map(page).join("\n");

test("rewrites core bootstrap statements and example ids for an empty world", () => {
	const text = [
		"The `core` bootstrap ships `standard`/`bonus`/`reaction`/`free`; modders may author their own (e.g. a \"swift\" channel) with no Rust change.",
		"Use `core/poisoned` and `core/turn/round_robin_scheduler`; keep `core/entity_id` and `core/stacking/single`.",
		"An authored or core field id with $'x' and $& in it.",
	].join("\n");
	assert.equal(
		emptyWorldReference(text),
		[
			"No channels are preloaded; author the channels your rules need (e.g. a primary or swift channel).",
			"Use `garden/poisoned` and `garden/turn/round_robin_scheduler`; keep `core/entity_id` and `core/stacking/single`.",
			"An authored field id with $'x' and $& in it.",
		].join("\n"),
	);
});

test("distinguishes legacy manifest-parser defaults from required tool references", () => {
  const served = emptyWorldReference(pinned);
  for (const field of ["remove_time_policy", "stacking_rule"]) {
    const row = served.split("\n").find((line) => line.startsWith(`| \`${field}\` |`));
    assert.match(row ?? "", /Legacy manifest-parser default; no (policy|discipline) row is preloaded\./, field);
    assert.match(row ?? "", /spellkave_define_condition requires an explicit bundle-owned .* id or inline .* definition\./, field);
  }
});

test("the pinned language reference still needs the empty-world rewrite", () => {
	const missing = EMPTY_WORLD_REWRITES.map(([from]) => from).filter((from) => !pinned.includes(from));
	assert.deepEqual(
		missing,
		[],
		missing.length === EMPTY_WORLD_REWRITES.length
			? "upstream is fixed: delete emptyWorldReference"
			: "upstream changed some statements: drop or update these rewrites in scripts/lib/empty-world-reference.ts",
	);
	const served = emptyWorldReference(pinned);
	for (const [from] of EMPTY_WORLD_REWRITES) assert.equal(served.includes(from), false, from);
});
