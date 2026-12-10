import type { ToolContract } from "./metadata";

const declared = new Map<string, ToolContract>();

/**
 * Declares one tool contract. Call it beside the tool's parameter schema so the tool's
 * descriptor and schema read as one unit.
 */
export function declareTool(contract: ToolContract): void {
	if (declared.has(contract.name)) {
		throw new Error(`Spellkave tool contract '${contract.name}' is declared twice.`);
	}
	declared.set(contract.name, contract);
}

/** Every tool contract declared so far, by name. */
export function declaredTools(): ReadonlyMap<string, ToolContract> {
	return declared;
}
