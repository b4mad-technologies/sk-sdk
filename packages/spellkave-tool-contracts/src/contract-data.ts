import contractDataJson from "./contracts-metadata.json" with { type: "json" };

/**
 * Canonical role labels used by presentation rosters.
 */
export const TOOL_ROLES = ["PLAYER", "DM", "AUTHOR"] as const;
/**
 * Role label selecting an offline presentation roster, rather than proof of live authority.
 */
export type ToolRole = (typeof TOOL_ROLES)[number];

/**
 * Execution scheduling hints carried by tool descriptors.
 */
export const TOOL_EXECUTION_MODES = ["parallel", "sequential"] as const;
/**
 * Descriptor scheduling hint for parallel or sequential execution.
 */
export type ToolExecutionMode = (typeof TOOL_EXECUTION_MODES)[number];

/**
 * Optional positional argument order and documented command examples projected by CLI hosts.
 */
export interface ToolCliMetadata {
	positionals?: readonly string[];
	examples?: readonly { command: string; description: string }[];
}

/**
 * Plain JSON-compatible object representation of a tool parameter schema.
 */
export type SerializedToolSchema = Record<string, unknown>;

/**
 * Portable tool descriptor data: schema, admission, presentation, scheduling and optional
 * prompt/CLI metadata.
 */
export interface ToolContractData {
	name: string;
	admission: import("./admission").ToolAdmission;
	authority?: { kind: "role-binding"; readSubject: boolean };
	label: string;
	description: string;
	parameters: SerializedToolSchema;
	executionMode: ToolExecutionMode;
	promptSnippet?: string;
	promptGuidelines?: readonly string[];
	cli?: ToolCliMetadata;
	roles: readonly ToolRole[];
}

/**
 * Hand-maintained descriptor and roster data before actual parameter schemas are joined from
 * the canonical schema registry.
 */
export interface ToolContractDataFile {
	format: "spellkave-tool-contracts/v1";
	tools: readonly Omit<ToolContractData, "parameters">[];
	rosters: Readonly<Record<ToolRole, readonly string[]>>;
}

/** Production contract data, hand-maintained: names, labels, descriptions, roles, CLI/prompt metadata. */
export const RAW_TOOL_CONTRACT_DATA = contractDataJson as ToolContractDataFile;
