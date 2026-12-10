import type { TSchema } from "typebox";
import { findToolDeclaration } from "./tool-declarations";

/** The canonical registry points every contract at its real TypeBox constant. */
export function getToolParameters(name: string): TSchema {
	const contract = findToolDeclaration(name);
	if (contract === undefined) throw new Error("Unknown Spellkave tool contract.");
	return contract.parameters;
}
