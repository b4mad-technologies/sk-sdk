// The language reference pages of @spellkave/validate-wasm describe a world
// with the server's `core` bootstrap. A world an author starts from is empty:
// no channels, anchor kinds or scheduler are preloaded, and authored ids live
// in the author's own bundle. Until the pinned package says so itself, the
// docs build rewrites those statements before serving the pages. A docs check
// fails once the package no longer contains them, so this file is removed then.

/** Statements of the pinned package that are false for an empty world, and what the docs say instead. */
export const EMPTY_WORLD_REWRITES: ReadonlyArray<readonly [string, string]> = [
	[
		'The server seeds core anchor kinds at bootstrap under `bundle_id="core"`; modders must not re-author those rows.',
		"No anchor-kind vocabulary is preloaded; define the kinds your bundle needs.",
	],
	[
		'The `core` bootstrap ships `standard`/`bonus`/`reaction`/`free`; modders may author their own (e.g. a "swift" channel) with no Rust change.',
		"No channels are preloaded; author the channels your rules need (e.g. a primary or swift channel).",
	],
	[
		"The `core` bundle supplies `core/turn/round_robin_scheduler`; exactly one row with `active = true` must exist per world.",
		"No scheduler is preloaded. Author a scheduler before using turn-based sessions; exactly one row with `active = true` must exist per world.",
	],
	[
		'| `remove_time_policy` | no | `string` | `"core/remove_policy/independent_lifetime"` |  |',
		'| `remove_time_policy` | no | `string` | `"core/remove_policy/independent_lifetime"` | Legacy manifest-parser default; no policy row is preloaded. spellkave_define_condition requires an explicit bundle-owned `remove_time_policy` id or inline `remove_policy` definition. |',
	],
	[
		'| `stacking_rule` | no | `string` | `"core/stacking/single"` |  |',
		'| `stacking_rule` | no | `string` | `"core/stacking/single"` | Legacy manifest-parser default; no discipline row is preloaded. spellkave_define_condition requires an explicit bundle-owned `stacking_rule` id or inline `stacking` definition. |',
	],
	["authored or core field id", "authored field id"],
	[
		"| `parameter_schema_json` | yes | `string` |  |  |",
		'| `parameter_schema_json` | yes | `string` |  | JSON object mapping parameter names to type hints, e.g. `{"ball_radius":"u32"}` for NodeBall; parameters then use `{"ball_radius":0}`. |',
	],
];

/** Kernel/runtime ids and pinned parser defaults; other `core/` examples become authored `garden/` ids. */
const KERNEL_OR_RUNTIME = [
	"core/remove_policy/",
	"core/stacking/",
	"core/dispatch_arg_",
	"core/entity_id",
	"core/session_id",
	"core/distance_to_actor_mm",
	"core/resolution_roll_modifier",
	"core/<term>",
	"core/owned",
	"core/grounded",
	"core/contained",
];

/** A language reference page as it reads for an empty world. */
export function emptyWorldReference(text: string): string {
	let out = text;
	for (const [from, to] of EMPTY_WORLD_REWRITES) out = out.replaceAll(from, () => to);
	return out.replace(/core\/[A-Za-z0-9_*/<>.-]+/g, (id: string) =>
		KERNEL_OR_RUNTIME.some((prefix) => id.startsWith(prefix)) ? id : id.replace("core/", "garden/"),
	);
}
