import { Type, type Static, type TSchema } from "typebox";
import { isOperationError, isToolArgumentValidationError, defineOperation, OperationError, ToolCapabilityUnavailableError,
	type Operation, type OperationContext, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import type { ValidateResult, LintResult, WriteTomlResult } from "./bundle.ts";
import type { exportDelta, inspectDelta } from "./delta-inspect.ts";

const readParameters = Type.Object({ path: Type.String(), deps: Type.Array(Type.String()), bundle: Type.Boolean() });
const patchParameters = Type.Object({ path: Type.String(), op: Type.String(), payload: Type.Record(Type.String(), Type.Unknown()), output: Type.String(), noValidate: Type.Boolean() });
const deltaParameters = Type.Object({ path: Type.String(), roots: Type.Array(Type.String(), { minItems: 1 }) });
const deltaExportParameters = Type.Object({ ...deltaParameters.properties, out: Type.Optional(Type.String()) });

/** Explicit file/validator effects; the Node adapter preserves errno and directory semantics. */
export interface ValidationFileServices {
	validate(params: Static<typeof readParameters>, signal: AbortSignal): Promise<ValidateResult>;
	lint(params: Static<typeof readParameters>, signal: AbortSignal): Promise<LintResult>;
	patch(params: Static<typeof patchParameters>, signal: AbortSignal): Promise<{ result: WriteTomlResult; ok: boolean }>;
	delta(params: Static<typeof deltaParameters>, signal: AbortSignal): Promise<Awaited<ReturnType<typeof inspectDelta>>>;
	deltaExport(params: Static<typeof deltaExportParameters>, signal: AbortSignal): Promise<Awaited<ReturnType<typeof exportDelta>>>;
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
			if (isOperationError(error) || isToolArgumentValidationError(error) || error instanceof ToolCapabilityUnavailableError) throw error;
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
		deltaExport: fileOperation({ name: "delta-export", description: "Export a delta without redundant scaffold headers", parameters: deltaExportParameters,
			rejections: [] as const, async run(params, { signal }) {
				return { kind: "ok", value: await services.deltaExport(params, signal) };
			} }),
	};
}

const renderParameters = Type.Object({ input: Type.String(), output: Type.String(), noValidate: Type.Boolean() });
const mapParameters = Type.Object({ ...readParameters.properties, graphId: Type.Optional(Type.String()) });
const mapOutputParameters = Type.Object({ ...mapParameters.properties, output: Type.String(), format: Type.String(), assetRoot: Type.Optional(Type.String()) });

/** Explicit manifest/map effects; terminal presentation belongs to the CLI renderer. */
export interface RenderingFileServices {
	render(params: Static<typeof renderParameters>, signal: AbortSignal): Promise<{ result: WriteTomlResult; ok: boolean }>;
	inspect(params: Static<typeof readParameters>, signal: AbortSignal): Promise<import("./bundle.ts").InspectResult>;
	mapInspect(params: Static<typeof mapParameters>, signal: AbortSignal): Promise<Record<string, unknown>>;
	mapRender(params: Static<typeof mapOutputParameters>, signal: AbortSignal): Promise<Record<string, unknown>>;
}

/** Build render/inspect/map operations over supplied effects, keeping terminal bytes outside results. */
export function createRenderingFileOperations(services: RenderingFileServices) {
	return {
		render: fileOperation({ name: "render", description: "Render a JSON manifest to TOML", parameters: renderParameters,
			rejections: ["validation_refused"] as const, async run(params, { signal }) {
				const { result, ok } = await services.render(params, signal);
				return ok ? { kind: "ok", value: result }
					: { kind: "rejected", code: "validation_refused", message: "Rendered manifest failed validation; nothing was written.", result };
			} }),
		inspect: fileOperation({ name: "inspect", description: "Inspect a manifest bundle", parameters: readParameters,
			rejections: [] as const, async run(params, { signal }) { return { kind: "ok", value: await services.inspect(params, signal) }; } }),
		mapInspect: fileOperation({ name: "map-inspect", description: "Inspect an authored place graph", parameters: mapParameters,
			rejections: [] as const, async run(params, { signal }) { return { kind: "ok", value: await services.mapInspect(params, signal) }; } }),
		mapRender: fileOperation({ name: "map-render", description: "Write an authored map", parameters: mapOutputParameters,
			rejections: [] as const, async run(params, { signal }) { return { kind: "ok", value: await services.mapRender(params, signal) }; } }),
	};
}
