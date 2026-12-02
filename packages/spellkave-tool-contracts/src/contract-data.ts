import contractDataJson from "./contracts-metadata.json" with { type: "json" };

/**
 * Lists the roles with canonical tool rosters.
 */
export const TOOL_ROLES = ["PLAYER", "DM", "AUTHOR"] as const;
/**
 * Selects the player, DM, or author roster used to present tools to a host.
 */
export type ToolRole = (typeof TOOL_ROLES)[number];

/**
 * Lists the scheduling declarations accepted by a canonical tool contract.
 */
export const TOOL_EXECUTION_MODES = ["parallel", "sequential"] as const;
/**
 * Declares whether a tool can be presented as parallel or sequential work.
 */
export type ToolExecutionMode = (typeof TOOL_EXECUTION_MODES)[number];

/**
 * Supplies positional argument names and worked examples for CLI command projection.
 */
export interface ToolCliMetadata {
	positionals?: readonly string[];
	examples?: readonly { command: string; description: string }[];
}

/**
 * Carries a plain JSON Schema object when contract parameters are serialized for
 * comparison or delivery.
 */
export type SerializedToolSchema = Record<string, unknown>;

/**
 * Combines a tool's metadata, serialized parameters, admission rules, and roster
 * membership as shared contract data.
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
 * Defines the format of the checked-in contract metadata before parameter schemas are
 * joined to its tool entries.
 */
export interface ToolContractDataFile {
	format: "spellkave-tool-contracts/v1";
	tools: readonly Omit<ToolContractData, "parameters">[];
	rosters: Readonly<Record<ToolRole, readonly string[]>>;
}

/** Production contract data, hand-maintained: names, labels, descriptions, roles, CLI/prompt metadata. */
export const RAW_TOOL_CONTRACT_DATA = contractDataJson as ToolContractDataFile;
