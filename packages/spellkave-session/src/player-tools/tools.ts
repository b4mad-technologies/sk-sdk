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
 * Binds the player roster with Node host capabilities. The host is responsible for
 * validating arguments before dispatch.
 */
export function createPlayerFacingTools(context: SpellkaveToolContext) {
	return createPortablePlayerFacingTools(context, nodeCapabilities, false);
}

/**
 * Binds the DM extension roster with Node host capabilities. The host is responsible for
 * validating arguments before dispatch.
 */
export function createDmExtensionTools(context: SpellkaveToolContext) {
	return createPortableDmExtensionTools(context, nodeCapabilities, false);
}

/**
 * Binds the typed player tool map with Node host capabilities. The caller can supply
 * existing player tool state when replacing the context.
 */
export function createPlayerFacingToolMap(context: SpellkaveToolContext, state?: PlayerToolState) {
	return createPortablePlayerFacingToolMap(context, nodeCapabilities, false, state);
}

export function createOrientTool(context: SpellkaveToolContext) {
	return createPortableOrientTool(context, nodeCapabilities, false);
}

/**
 * Binds the map tool with Node host capabilities so a caller can render visible graph or
 * grid views. The host is responsible for validating arguments before dispatch.
 */
export function createMapTool(context: SpellkaveToolContext) {
	return createPortableMapTool(context, nodeCapabilities, false);
}
