import type { TSchema } from "typebox";
import { admitsTool } from "./admission";

import {
	RAW_TOOL_CONTRACT_DATA,
	type ToolContractData,
	type ToolGroup,
	type ToolRole,
} from "./contract-data";
import { TOOL_DECLARATIONS } from "./tool-declarations";

export {
	TOOL_EXECUTION_MODES,
	TOOL_GROUP_IDS,
	TOOL_GROUPS,
	TOOL_ROLES,
	type ToolCliMetadata,
	type ToolGroup,
	type ToolContractData,
	type ToolExecutionMode,
	type ToolExample,
	type ToolRole,
} from "./contract-data";

/** Portable descriptor bound to the actual TypeBox schema source. */
export interface ToolContract extends Omit<ToolContractData, "parameters"> {
	parameters: TSchema;
}

/**
 * Canonical descriptor list joined to each tool’s actual TypeBox parameter schema.
 */
export const TOOL_CONTRACTS: readonly ToolContract[] = TOOL_DECLARATIONS;

/** Ordered host-presentation rosters captured before the package cut. */
export const TOOL_ROLE_ROSTERS = RAW_TOOL_CONTRACT_DATA.rosters;

const contractsByName = new Map(TOOL_CONTRACTS.map((contract) => [contract.name, contract]));

/**
 * Returns the canonical descriptor for an exact tool name, throwing when no contract is
 * registered.
 */
export function getToolContract(name: string): ToolContract {
	const contract = contractsByName.get(name);
	if (contract === undefined) throw new Error(`Unknown Spellkave tool contract '${name}'.`);
	return contract;
}

/**
 * Resolves an offline role roster to canonical descriptors in the roster’s presentation order.
 * Live hosts additionally filter by current authority.
 */
export function toolContractsForRole(role: ToolRole): readonly ToolContract[] {
	return TOOL_ROLE_ROSTERS[role].map(getToolContract);
}

/**
 * The role roster's contracts whose group is one of `groups`, in roster order. Tools
 * without a group (every PLAYER and DM tool) are never included.
 */
export function toolContractsForGroups(
	role: ToolRole,
	groups: readonly ToolGroup[],
): readonly ToolContract[] {
	return toolContractsForRole(role).filter(
		(contract) => contract.group !== undefined && groups.includes(contract.group),
	);
}

/** Canonical PLAYER order followed by admitted elevated contracts in registry order. */
export function toolContractsForAuthority(
	authority: import("./admission").LiveToolAuthority,
	ports: readonly string[],
): readonly ToolContract[] {
	const player = toolContractsForRole("PLAYER");
	const ordered = [...player, ...TOOL_CONTRACTS.filter((contract) => !player.includes(contract))];
	return ordered.filter((contract) => admitsTool(contract.admission, authority, ports));
}
