import { Type } from "typebox";
import { declareTool } from "./declare-tool";
export const RENDER_SCENE_TOOL = "spellkave_render_scene";
export const STAGE_SCENE_TOOL = "spellkave_stage_scene";
// What the texts below state is checked offline in
// packages/spellkave-author-tools/src/__tests__/scene-render.test.ts,
// scene-tools.test.ts and write-and-grant-text.test.ts.
export const RENDER_SCENE_PARAMS = Type.Object(
	{
		package: Type.Record(Type.String(), Type.Unknown({ description: "A package field." }), {
			description:
				"Exactly: format 'spellkave-scene/v1', id, version, bundle_id (owner of the run), blueprint_id, dependencies (bundle ids) and figures (key, entity_def_id, node_local_id, name, kind, default_count, max_count).",
		}),
		values: Type.Record(Type.String(), Type.Unknown({ description: "A value." }), {
			description:
				"anchor_id (a dependency place node), optional bearing_deg and counts per figure key, e.g. {\"anchor_id\": \"catalog/room/entry\", \"counts\": {\"targets\": 2}}.",
		}),
		setup_name: Type.String({
			pattern: "^[a-z0-9][a-z0-9._-]{0,63}$",
			description: "Name of this run, e.g. 'trial-b'; a name whose graph or figure keys the dependencies already hold is refused.",
		}),
		dependencies: Type.Array(Type.String(), {
			maxItems: 32,
			description:
				"TOML text of each bundle in package.dependencies, at most 1,048,576 characters each, holding the blueprint, anchor and entity definitions.",
		}),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_render_scene",
	group: "scenes",
	label: "Render scene",
	description:
		"Turn a scene package (a blueprint place graph plus figure groups) into a plan for one run: a copy of the blueprint at an anchor node, then figures, keyed under '<bundle_id>/<setup_name>'. " +
		"It validates both phases offline against the dependency TOML and writes nothing; an invalid field throws, naming it. " +
		"On a live caller connection serving scene sources it also requires the world's blueprint to be complete and empty, else throws, and pins caller and world in plan.source_review; only such a plan can be staged. " +
		"The answer is ok with plan. " +
		"spellkave_docs doc=parameterized-scenes shows a package and the workflow.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: RENDER_SCENE_PARAMS,
});

export const STAGE_SCENE_PARAMS = Type.Object(
	{
		plan: Type.Record(Type.String(), Type.Unknown({ description: "A plan field." }), {
			description: "plan from spellkave_render_scene, unmodified.",
		}),
		expected_world_instance_id: Type.String({
			minLength: 1,
			description: "plan.source_review.world_instance_id.",
		}),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_stage_scene",
	group: "scenes",
	label: "Stage scene",
	description:
		"Create a rendered scene in the connected world at once, as you, in two applies, graph then population; a later failure does not undo the first. " +
		"Pass a plan rendered on this connection, unmodified: an offline or changed plan, an expected_world_instance_id other than the plan's, or a connection without scene sources throws. " +
		"The answer is a receipt: each phase 'committed', 'refused' or 'unknown', figures with entity ids when readable, cleanup guidance; ok only when both committed. " +
		"A changed caller, world or blueprint since rendering answers ok false with the graph phase 'refused' before sending; a phase the world refused or did not confirm in time is also 'refused' and may have written. " +
		"Nothing is retried: after 'unknown' or 'refused' read the world, and render again under a new setup_name.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: ["scenes"],
		inputModes: ["resolved scene plan payload"],
		limitations: [
			"Complete Internal source read and destination write authority required; cleanup coverage remains unknown.",
		],
		argumentGates: [
			"Strict graph-only source guard and every phase world-instance guard recheck on the server.",
		],
	},
	parameters: STAGE_SCENE_PARAMS,
});

