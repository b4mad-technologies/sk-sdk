import { Type, type Static, type TSchema } from "typebox";
import { isOperationError, isToolArgumentValidationError, defineOperation, OperationError, ToolCapabilityUnavailableError } from "@spellkave/tool-contracts/operation";
import { UsageError } from "./args.ts";
import type { configRows } from "./config.ts";

type Result<T> = T | Promise<T>;
const scope = Type.Union([Type.Literal("project"), Type.Literal("global")]);
/** Profile/file ports over an already resolved, validated configuration snapshot. */
export interface ConfigManagementServices {
	show(): Result<{ values: ReturnType<typeof configRows>; current_context: string | null }>;
	paths(): Result<{ paths: { scope: string; path: string; exists: boolean }[] }>;
	contexts(): Result<{ current: string | null; contexts: { name: string; current: boolean; url?: string; db?: string; error?: string }[] }>;
	useContext(name: string): Result<{ context: string; path: string }>;
	currentContext(): Result<{ context: string | null }>;
	view(): Result<Record<string, unknown>>;
	set(scope: "project" | "global", key: string, value: string): Result<{ scope: string; key: string; value: string; path: string }>;
	unset(scope: "project" | "global", key: string): Result<{ scope: string; key: string; value: null; removed: boolean; path: string }>;
}
function configOperation<P extends TSchema, V>(name: string, parameters: P, run: (params: Static<P>) => Result<V>) {
	return defineOperation({ world: "none", name, description: `Manage ${name}`, parameters,
		async run(params) {
			try { return { kind: "ok", value: await run(params) }; }
			catch (error) {
				if (isOperationError(error) || isToolArgumentValidationError(error) || error instanceof ToolCapabilityUnavailableError) throw error;
				throw new OperationError(error instanceof UsageError ? "configuration" : "filesystem", error instanceof Error ? error.message : String(error), { cause: error });
			}
		} });
}
/** Build read/write configuration operations without output, connection acquisition or revalidation. */
export function createConfigOperations(services: ConfigManagementServices) {
	return {
		show: configOperation("config-show", Type.Object({}), () => services.show()),
		path: configOperation("config-path", Type.Object({}), () => services.paths()),
		contexts: configOperation("config-contexts", Type.Object({}), () => services.contexts()),
		useContext: configOperation("config-use-context", Type.Object({ name: Type.String() }), ({ name }) => services.useContext(name)),
		currentContext: configOperation("config-current-context", Type.Object({}), () => services.currentContext()),
		view: configOperation("config-view", Type.Object({}), () => services.view()),
		set: configOperation("config-set", Type.Object({ scope, key: Type.String(), value: Type.String() }), params => services.set(params.scope, params.key, params.value)),
		unset: configOperation("config-unset", Type.Object({ scope, key: Type.String() }), params => services.unset(params.scope, params.key)),
	};
}
