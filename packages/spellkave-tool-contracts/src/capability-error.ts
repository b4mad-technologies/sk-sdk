/** Stable error raised when a host composes a tool without a required port. */
export const TOOL_CAPABILITY_UNAVAILABLE = "tool_capability_unavailable";

/**
 * Reports a required host capability missing from a composed tool, preserving tool name and
 * capability alongside the stable error code.
 */
export class ToolCapabilityUnavailableError extends Error {
	readonly code = TOOL_CAPABILITY_UNAVAILABLE;
	readonly toolName: string;
	readonly capability: string;

	constructor(toolName: string, capability: string) {
		super(`Tool '${toolName}' requires unavailable capability '${capability}'.`);
		this.name = "ToolCapabilityUnavailableError";
		this.toolName = toolName;
		this.capability = capability;
	}
}
