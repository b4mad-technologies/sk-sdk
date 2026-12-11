// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Explicit spatial rows isolate unrelated verb tests from empty-world prerequisites."}
import { inspectManifest, renderSchemaManifest } from "@spellkave/world-manifest";
import {
	createAuthorFacingBoundTools as bindAuthorTools,
	type AuthorFacingBoundTool,
} from "../../authoring";
import type { ToolResult } from "../../tool-registry";

function isContentBlock(value: unknown): value is ToolResult<unknown>["content"][number] {
	if (value === null || typeof value !== "object" || !("type" in value)) return false;
	if (value.type === "text") return "text" in value && typeof value.text === "string";
	return value.type === "image" && "data" in value && typeof value.data === "string"
		&& "mimeType" in value && typeof value.mimeType === "string";
}

function isToolResult(value: unknown): value is Pick<ToolResult<unknown>, "content" | "details"> {
	return value !== null && typeof value === "object" && "details" in value
		&& "content" in value && Array.isArray(value.content) && value.content.every(isContentBlock);
}

/** The heterogeneous public registry returns unknown; check the envelope before tests inspect it. */
export function checkedAuthorTool(tool: AuthorFacingBoundTool) {
	return {
		...tool,
		execute: async (...call: Parameters<AuthorFacingBoundTool["execute"]>) => {
			const result = await tool.execute(...call);
			if (!isToolResult(result)) throw new Error(`invalid AUTHOR result from ${tool.name}`);
			return result;
		},
	};
}

export function createAuthorFacingBoundTools(...args: Parameters<typeof bindAuthorTools>) {
	return bindAuthorTools(...args).map(checkedAuthorTool);
}

/** Explicit spatial fixture for tests of unrelated verbs. Production starts empty. */
export function createSpatialFixtureBoundTools(...args: Parameters<typeof bindAuthorTools>) {
	const [context] = args;
	return createAuthorFacingBoundTools(...args).map(tool => ({
		...tool,
		execute: async (...call: Parameters<typeof tool.execute>) => {
			if (tool.name === "spellkave_author_place") {
				const params = call[1] as { bundle?: string; nodes?: Record<string, unknown>[]; substrate?: string };
				const bundle = params.bundle ?? context.defaultBundle ?? "test";
				const source = context.workspace.readToml();
				const manifest = source ? inspectManifest(source).manifest as Record<string, unknown> : { schema_version: "1.0.0" };
				const add = (kind: string, key: string, row: Record<string, unknown>) => {
					const rows = (manifest[kind] ??= []) as Record<string, unknown>[];
					if (!rows.some(r => r[key] === row[key])) rows.push({ ...row, bundle_id: bundle });
				};
				add("coordinate_kind_definitions", "coordinate_kind_id", { coordinate_kind_id: `${bundle}/local`, encoding: "GraphLocal", description: "Test coordinates" });
				add("substrate_definitions", "substrate_id", { substrate_id: params.substrate ?? "outdoor", coordinate_kind_id: `${bundle}/local`, description: "Test substrate" });
				add("area_shape_definitions", "shape_id", { shape_id: `${bundle}/area/node_ball`, geometry: "NodeBall", parameter_schema_json: '{"ball_radius":"u32"}', description: "Test extent" });
				add("pose_component_definitions", "component_id", { component_id: "elevation", unit: "level_index", description: "Test elevation" });
				context.workspace.writeToml(renderSchemaManifest(manifest));
				if (params.nodes) call[1] = { ...params, nodes: params.nodes.map(node => ({ extent_shape_id: `${bundle}/area/node_ball`, extent_params_json: '{"ball_radius":0}', ...node })) } as typeof call[1];
			}
			return tool.execute(...call);
		},
	}));
}
