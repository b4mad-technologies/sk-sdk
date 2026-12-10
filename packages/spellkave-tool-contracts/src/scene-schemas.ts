import { Type } from "typebox";
import { declareTool } from "./declare-tool";
export const RENDER_SCENE_TOOL = "spellkave_render_scene";
export const STAGE_SCENE_TOOL = "spellkave_stage_scene";
export const RENDER_SCENE_PARAMS = Type.Object(
	{
		package: Type.Record(Type.String(), Type.Unknown(), {
			description:
				"Resolved spellkave-scene/v1 data package; no executable templates or filesystem paths.",
		}),
		values: Type.Record(Type.String(), Type.Unknown(), {
			description: "Data values: anchor_id, optional bearing_deg and counts.",
		}),
		setup_name: Type.String({ pattern: "^[a-z0-9][a-z0-9._-]{0,63}$" }),
		dependencies: Type.Array(Type.String(), {
			maxItems: 32,
			description: "Resolved dependency TOML payloads for offline validation.",
		}),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_render_scene",
	label: "Render scene",
	description: "Render a spellkave-scene/v1 data package, values and dependency TOML payloads into validated ordinary manifests and deterministic setup keys. Offline render never mutates or proves live admission. On a caller connection, preview pins a complete empty blueprint and the selected caller/world. Hosted calls accept payloads, never filesystem paths or executable packages.",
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
		plan: Type.Record(Type.String(), Type.Unknown(), {
			description: "Unmodified plan from a connected render_scene preview.",
		}),
		expected_world_instance_id: Type.String({ minLength: 1 }),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_stage_scene",
	label: "Stage scene",
	description: "Explicitly stage an unmodified connected scene preview as the same caller in the expected world instance. Existing apply admission guards graph expansion and population; each phase reports committed, refused or unknown. Never retries an unknown result, resets a reused name or grants controller/deletion authority. Inspect the world before recovery; graph Despawn ejects occupants and leaves cleanup residuals.",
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

