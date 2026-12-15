import { TOOL_CONTRACTS, toolContractsForRole } from "../../packages/spellkave-tool-contracts/src/index.ts";

// Existing CLI aliases live outside the roster metadata and remain bounded by
// the source exceptions. This independent inventory pins their command tree.
const aliases: Record<string, string[][]> = {
	spellkave_can_i: [["can-i"]], spellkave_grant_role: [["grant"]], spellkave_revoke_role: [["revoke"]],
	spellkave_list_grants: [["grants"]], spellkave_prepare_hand_over: [["grants", "prepare-hand-over"]],
	spellkave_hand_over_role: [["grants", "hand-over"]], spellkave_export_grants: [["grants", "export"]],
};
export function cliMetadata() {
	const defaults = new Set([...toolContractsForRole("AUTHOR"), ...toolContractsForRole("PLAYER")].map(tool => tool.name));
	return TOOL_CONTRACTS.map(tool => ({ name: tool.name, roles: tool.roles,
		paths: defaults.has(tool.name) ? [["tool", tool.name], [tool.name.replace(/^spellkave_/, "")], ...(aliases[tool.name] ?? [])] : [],
		positionals: tool.cli?.positionals ?? [],
	}));
}
