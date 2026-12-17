import { Type, type Static, type TSchema } from "typebox";
import { isOperationError, defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { UsageError } from "./args.ts";

/** Read-only metadata discovery over the invocation's resolved registry/configuration. */
export interface MetadataServices {
	tools(): readonly Record<string, unknown>[];
	plugins(): readonly Record<string, unknown>[];
	help(path: readonly string[]): readonly string[];
	/** Plain `sk`: text lines and the same overview as one record. */
	quickStart(signal: AbortSignal): Promise<{ readonly lines: readonly string[]; readonly record: Record<string, unknown> }>;
}
/** Presentation data only; the renderer chooses the output stream and format. */
export interface MetadataValue {
	readonly records?: readonly Record<string, unknown>[];
	readonly hints?: readonly string[];
	readonly lines?: readonly string[];
	/** Plain `sk`: text on stdout in text mode, else the record. */
	readonly overview?: { readonly lines: readonly string[]; readonly record: Record<string, unknown> };
}
function metadataOperation<P extends TSchema>(name: string, parameters: P, read: (params: Static<P>, signal: AbortSignal) => MetadataValue | Promise<MetadataValue>) {
	return defineOperation({ world: "none", name, description: `Read ${name} metadata`, parameters,
		async run(params, { signal }) {
			try { return { kind: "ok", value: await read(params, signal) }; }
			catch (error) {
				if (isOperationError(error)) throw error;
				throw new OperationError(signal.aborted ? "aborted" : error instanceof UsageError ? "configuration" : "filesystem", error instanceof Error ? error.message : String(error), { cause: error });
			}
		} });
}
/** Metadata operations execute no target verb, acquire no world and return no status codes. */
export function createMetadataOperations(services: MetadataServices) {
	return {
		list: metadataOperation("list", Type.Object({}), () => ({ records: [{ kind: "tool_list", tools: services.tools() }], hints: ["Next: run sk help <tool> to see one tool's purpose and flags."] })),
		pluginList: metadataOperation("plugin-list", Type.Object({}), () => ({ records: services.plugins(), hints: ["Next: run sk help <group> to see one plugin's commands."] })),
		help: metadataOperation("help", Type.Object({ path: Type.Array(Type.String()) }), ({ path }) => ({ lines: services.help(path) })),
		quickStart: metadataOperation("quick-start", Type.Object({}), async (_params, signal) => {
			return { overview: await services.quickStart(signal) };
		}),
	};
}
