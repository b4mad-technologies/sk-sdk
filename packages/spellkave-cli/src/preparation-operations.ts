import { Type } from "typebox";
import { isOperationError, defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { prepareAuthoring, type AuthoringPreparationPorts, type AuthoringPreparationResult } from "./authoring-prepare.ts";

/** Explicit preparation effects and installed-package metadata. */
export interface PreparationServices {
	readonly authoring: AuthoringPreparationPorts;
	skillPath(): string;
}
/** Build corpus-preparation and installed-skill metadata operations without Node imports. */
export function createPreparationOperations(services: PreparationServices) {
	return {
		authoring: defineOperation({ world: "none", name: "authoring-prepare", description: "Prepare the authoring corpus", parameters: Type.Object({}),
			async run(_, context) {
				let result: AuthoringPreparationResult;
				try { result = await prepareAuthoring(services.authoring, context.signal, event => context.progress?.({ message: event.message })); }
				catch (error) {
					if (isOperationError(error)) throw error;
					throw new OperationError(context.signal.aborted ? "aborted" : "process", error instanceof Error ? error.message : String(error), { cause: error });
				}
				if (context.signal.aborted) throw new OperationError("aborted", "Operation cancelled.", { cause: result });
				if (!result.ok) throw new OperationError("process", "Authoring corpus preparation failed.", { cause: result });
				return { kind: "ok", value: result };
			} }),
		skill: defineOperation({ world: "none", name: "skill-path", description: "Locate the installed skill", parameters: Type.Object({}),
			async run() { return { kind: "ok", value: { path: services.skillPath() } }; } }),
	};
}
