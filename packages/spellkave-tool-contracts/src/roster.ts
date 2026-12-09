import { type ToolRole, toolContractsForRole } from "./metadata";

/**
 * Canonical player presentation descriptors in registry-defined roster order.
 */
export const PLAYER_TOOL_CONTRACTS = toolContractsForRole("PLAYER");
/**
 * Canonical DM presentation descriptors in registry-defined roster order.
 */
export const DM_TOOL_CONTRACTS = toolContractsForRole("DM");
/**
 * Canonical author presentation descriptors in registry-defined roster order.
 */
export const AUTHOR_TOOL_CONTRACTS = toolContractsForRole("AUTHOR");

/**
 * Player presentation tool names derived from the canonical descriptors.
 */
export const PLAYER_TOOL_NAMES = PLAYER_TOOL_CONTRACTS.map((contract) => contract.name);
/**
 * DM presentation tool names derived from the canonical descriptors.
 */
export const DM_TOOL_NAMES = DM_TOOL_CONTRACTS.map((contract) => contract.name);
/**
 * Author presentation tool names derived from the canonical descriptors.
 */
export const AUTHOR_TOOL_NAMES = AUTHOR_TOOL_CONTRACTS.map((contract) => contract.name);

/**
 * Returns the canonical tool names in a selected offline role roster’s order.
 */
export function toolNamesForRole(role: ToolRole): readonly string[] {
	return toolContractsForRole(role).map((contract) => contract.name);
}
