import { OperationError } from "@spellkave/tool-contracts/operation";

/** Captured generator diagnostic, also eligible for immediate message-only progress. */
export interface AuthoringDiagnostic { readonly stream: "stdout" | "stderr"; readonly message: string }
/** Explicit source-checkout/process ports; preparation itself has no output sink. */
export interface AuthoringPreparationPorts {
	available(): boolean;
	generate(signal: AbortSignal, diagnostic: (event: AuthoringDiagnostic) => void): Promise<boolean>;
}
/** Durable preparation result, including diagnostics captured before settlement. */
export interface AuthoringPreparationResult {
	readonly kind: "authoring_step";
	readonly phase: "generate";
	readonly command: readonly string[];
	readonly ok: boolean;
	readonly diagnostics: readonly AuthoringDiagnostic[];
}

/** Prepare the corpus through supplied ports and return data, never an exit status. */
export async function prepareAuthoring(ports: AuthoringPreparationPorts, signal: AbortSignal,
	progress?: (event: AuthoringDiagnostic) => void): Promise<AuthoringPreparationResult> {
	if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
	if (!ports.available()) throw new OperationError("configuration", "sk authoring prepare requires an sk-sdk source checkout with dependencies installed");
	const diagnostics: AuthoringDiagnostic[] = [];
	const ok = await ports.generate(signal, event => { diagnostics.push(event); progress?.(event); });
	return { kind: "authoring_step", phase: "generate", command: ["node", "scripts/generate-authoring-corpus.ts", "--prepare"], ok, diagnostics };
}
