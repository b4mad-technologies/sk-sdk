import { type ToolRole, toolContractsForRole } from "./metadata";

/** The ordered gameplay contracts a host uses for the player tool surface. */
export const PLAYER_TOOL_CONTRACTS = toolContractsForRole("PLAYER");
/** The ordered DM extension contracts a host uses to add world-management verbs. */
export const DM_TOOL_CONTRACTS = toolContractsForRole("DM");
/** The ordered authoring contracts used by authoring hosts and their command registry. */
export const AUTHOR_TOOL_CONTRACTS = toolContractsForRole("AUTHOR");

/** Player registry names in presentation order, used to register and enumerate player tools. */
export const PLAYER_TOOL_NAMES = PLAYER_TOOL_CONTRACTS.map((contract) => contract.name);
/** DM extension registry names in presentation order, used to select the DM tool definitions. */
export const DM_TOOL_NAMES = DM_TOOL_CONTRACTS.map((contract) => contract.name);
/** Author registry names in presentation order so hosts can assemble a matching implementation roster. */
export const AUTHOR_TOOL_NAMES = AUTHOR_TOOL_CONTRACTS.map((contract) => contract.name);

export function toolNamesForRole(role: ToolRole): readonly string[] {
	return toolContractsForRole(role).map((contract) => contract.name);
}
