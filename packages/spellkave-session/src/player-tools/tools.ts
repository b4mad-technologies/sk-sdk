import {
	createDmExtensionTools as createPortableDmExtensionTools,
	createMapTool as createPortableMapTool,
	createOrientTool as createPortableOrientTool,
	createPlayerFacingToolMap as createPortablePlayerFacingToolMap,
	createPlayerFacingTools as createPortablePlayerFacingTools,
	createSpellkaveTools as createPortableSpellkaveTools,
	type PlayerToolState,
	type SpellkaveToolContext,
} from "@spellkave/session/player";
import type { NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import { companionNodeCapabilities } from "./node-adapter.ts";

export * from "@spellkave/session/player";
export { createPortablePlayerFacingTools };

const nodeCapabilities: NodeToolCapabilities = companionNodeCapabilities;

/** Node host compatibility: portable definitions plus the explicit Node ports. */
export function createSpellkaveTools(context: SpellkaveToolContext) {
	return createPortableSpellkaveTools(context, nodeCapabilities, false);
}

/**
 * Binds portable player-facing tools with the package’s explicit Node capabilities. Argument
 * validation is delegated to the calling host.
 */
export function createPlayerFacingTools(context: SpellkaveToolContext) {
	return createPortablePlayerFacingTools(context, nodeCapabilities, false);
}

/**
 * Binds the DM extension roster with the package’s explicit Node capabilities.
 */
export function createDmExtensionTools(context: SpellkaveToolContext) {
	return createPortableDmExtensionTools(context, nodeCapabilities, false);
}

/**
 * Builds the Node-capable player tool lookup, reusing supplied per-player state when present.
 */
export function createPlayerFacingToolMap(context: SpellkaveToolContext, state?: PlayerToolState) {
	return createPortablePlayerFacingToolMap(context, nodeCapabilities, false, state);
}

/**
 * Binds the player orientation tool with the package’s Node capabilities.
 */
export function createOrientTool(context: SpellkaveToolContext) {
	return createPortableOrientTool(context, nodeCapabilities, false);
}

/**
 * Binds the player map tool with the package’s Node capabilities.
 */
export function createMapTool(context: SpellkaveToolContext) {
	return createPortableMapTool(context, nodeCapabilities, false);
}
