import type { OperationContext } from "@spellkave/tool-contracts/operation";
import {
	createDmExtensionTools as createPortableDmExtensionTools,
	createPlayerFacingToolMap as createPortablePlayerFacingToolMap,
	createPlayerFacingTools as createPortablePlayerFacingTools,
	createSpellkaveTools as createPortableSpellkaveTools,
	type PlayerToolState,
	type SpellkaveToolContext,
} from "@spellkave/play-tools";
import type { NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import { companionNodeCapabilities } from "./node-adapter.ts";

export * from "@spellkave/play-tools";
export { createPortablePlayerFacingTools };

const nodeCapabilities: NodeToolCapabilities = companionNodeCapabilities;

/** Node delivery: portable definitions plus the explicit Node ports. */
export function createSpellkaveTools(invocation: OperationContext<"session", SpellkaveToolContext>) {
	return createPortableSpellkaveTools(invocation, nodeCapabilities);
}

/**
 * Binds portable player-facing tools with the package’s explicit Node capabilities. Native
 * operation validation preserves agent malformed-argument receipts.
 */
export function createPlayerFacingTools(invocation: OperationContext<"session", SpellkaveToolContext>) {
	return createPortablePlayerFacingTools(invocation, nodeCapabilities);
}

/**
 * Binds the DM extension roster with the package’s explicit Node capabilities.
 */
export function createDmExtensionTools(invocation: OperationContext<"session", SpellkaveToolContext>) {
	return createPortableDmExtensionTools(invocation, nodeCapabilities);
}

/**
 * Builds the Node-capable player tool lookup, reusing supplied per-player state when present.
 */
export function createPlayerFacingToolMap(invocation: OperationContext<"session", SpellkaveToolContext>, state?: PlayerToolState) {
	return createPortablePlayerFacingToolMap(invocation, nodeCapabilities, state);
}
