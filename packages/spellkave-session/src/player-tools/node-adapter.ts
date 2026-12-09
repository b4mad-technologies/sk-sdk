import { nodeToolCapability } from "@spellkave/author-tools/node";
import type { NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";

/**
 * Node capabilities supplied by the session's tool-binding factories.
 * Portable definition bodies receive this only through runtime `bindTool`;
 * browser hosts bind tool-runtime directly and intentionally omit it.
 */
export const companionNodeCapabilities: NodeToolCapabilities = { node: nodeToolCapability };
