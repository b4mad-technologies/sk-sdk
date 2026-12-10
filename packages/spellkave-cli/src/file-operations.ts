import { Type, type Static, type TSchema } from "typebox";
import { defineOperation, OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError,
	type Operation, type OperationContext, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import type { ValidateResult, LintResult, WriteTomlResult } from "./bundle.ts";
import type { inspectDelta } from "./delta-inspect.ts";

const readParameters = Type.Object({ path: Type.String(), deps: Type.Array(Type.String()), bundle: Type.Boolean() });
const patchParameters = Type.Object({ path: Type.String(), op: Type.String(), payload: Type.Record(Type.String(), Type.Unknown()), output: Type.String(), noValidate: Type.Boolean() });
const deltaParameters = Type.Object({ path: Type.String(), roots: Type.Array(Type.String(), { minItems: 1 }) });

/** Explicit file/validator effects; the Node adapter preserves errno and directory semantics. */
export interface ValidationFileServices {
	validate(params: Static<typeof readParameters>, signal: AbortSignal): Promise<ValidateResult>;
	lint(params: Static<typeof readParameters>, signal: AbortSignal): Promise<LintResult>;
	patch(params: Static<typeof patchParameters>, signal: AbortSignal): Promise<{ result: WriteTomlResult; ok: boolean }>;
	delta(params: Static<typeof deltaParameters>, signal: AbortSignal): Promise<Awaited<ReturnType<typeof inspectDelta>>>;
}

/** A rejected file operation retains the entire library result for lossless rendering. */
export type FileOperationOutcome<V, Code extends string> =
	| Extract<OperationOutcome<V>, { kind: "ok" }>
	| { readonly kind: "rejected"; readonly code: Code; readonly message: string; readonly result: V };

/** Native file operation with a typed result in both success and rejection arms. */
export interface FileOperation<P extends TSchema, V, Code extends string> extends Operation<P, V, "none", unknown, Code> {
	run(params: Static<P>, context: OperationContext): Promise<FileOperationOutcome<V, Code>>;
}

function fileOperation<P extends TSchema, V, Code extends string>(definition: {
	name: string; description: string; parameters: P; rejections: readonly Code[];
	run(params: Static<P>, context: OperationContext): Promise<FileOperationOutcome<V, Code>>;
}): FileOperation<P, V, Code> {
	return defineOperation({ ...definition, world: "none", async run(params, context) {
		try {
			const outcome = await definition.run(params, context);
			if (context.signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
			return outcome;
		}
		catch (error) {
			if (context.signal.aborted) throw new OperationError("aborted", "Operation cancelled.", { cause: error });
			if (error instanceof OperationError || error instanceof ToolArgumentValidationError || error instanceof ToolCapabilityUnavailableError) throw error;
			throw new OperationError("filesystem", error instanceof Error ? error.message : String(error), { cause: error });
		}
	} }) as FileOperation<P, V, Code>;
}

/** Build validate/lint/patch/delta operations over supplied effects, without output or exit channels. */
export function createValidationFileOperations(services: ValidationFileServices) {
	return {
		validate: fileOperation({ name: "validate", description: "Validate a manifest", parameters: readParameters,
			rejections: ["fatal_diagnostics"] as const, async run(params, { signal }) {
				const result = await services.validate(params, signal);
				return result.valid ? { kind: "ok", value: result }
					: { kind: "rejected", code: "fatal_diagnostics", message: "Manifest has fatal diagnostics.", result };
			} }),
		lint: fileOperation({ name: "lint", description: "Lint a manifest", parameters: readParameters,
			rejections: [] as const, async run(params, { signal }) {
				const result = await services.lint(params, signal);
				// Dependency-only findings remain visible in value, but cannot trip strict mode.
				return { kind: "ok", value: result, findings: result.clean ? [] : result.findings.map(finding => ({ code: finding.rule, message: finding.message })) };
			} }),
		patch: fileOperation({ name: "patch", description: "Patch a manifest file", parameters: patchParameters,
			rejections: ["validation_refused"] as const, async run(params, { signal }) {
				const { result, ok } = await services.patch(params, signal);
				return ok ? { kind: "ok", value: result }
					: { kind: "rejected", code: "validation_refused", message: "Patched manifest failed validation; nothing was written.", result };
			} }),
		delta: fileOperation({ name: "delta-inspect", description: "Inspect an offline delta", parameters: deltaParameters,
			rejections: ["invalid_context"] as const, async run(params, { signal }) {
				const result = await services.delta(params, signal);
				return result.validation.valid && result.validation.missingIncludes.length === 0
					? { kind: "ok", value: result }
					: { kind: "rejected", code: "invalid_context", message: "Delta context has fatal diagnostics or missing includes.", result };
			} }),
	};
}
