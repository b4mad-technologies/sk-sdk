import {
	dsl_reference_json,
	manifest_schema_json,
} from "@spellkave/validate-wasm";

/**
 * Argument name and declared shape in the validator’s DSL reference.
 */
export interface DslArgReference {
	name: string;
	shape: string;
}

/**
 * Operator reference with expression/result families, argument shapes, notes, examples and
 * expression-versus-frame-write authoring classification.
 */
export interface DslOperatorReference {
	operator: string;
	expression_kind: string;
	returns: string;
	args: DslArgReference[];
	notes: string[];
	examples: string[];
	/** `"expression"` = parseable DSL text; `"frame_write"` = structured consequence row (example is conceptual, not DSL). */
	authoring: "expression" | "frame_write";
}

/**
 * Installed validator’s declared DSL operator reference.
 */
export interface DslReference {
	operators: DslOperatorReference[];
}

/**
 * Plain object returned by the installed validator’s manifest schema reference.
 */
export type ManifestSchema = Record<string, unknown>;

/**
 * Decodes the manifest schema reference supplied by the installed validator WASM package.
 */
export function describeManifestSchema(): ManifestSchema {
	return JSON.parse(manifest_schema_json()) as ManifestSchema;
}

/**
 * Decodes the DSL operator reference supplied by the installed validator WASM package.
 */
export function describeDsl(): DslReference {
	return JSON.parse(dsl_reference_json()) as DslReference;
}
