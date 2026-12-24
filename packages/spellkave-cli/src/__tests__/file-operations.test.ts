import { expect, expectTypeOf, it, vi } from "vitest";
import { LINT_RULES, type Diagnostic } from "@spellkave/world-manifest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";
import { createValidationFileOperations, type ValidationFileServices, type ValidateResult, type LintResult } from "../index.ts";
import { runCli } from "../cli.ts";
import { createRecordIo } from "../output.ts";
import { collect } from "./helpers.ts";

const read = { path: "manifest.toml", deps: ["dep.toml"], bundle: true };
const warning: Diagnostic = { code: "warning", severity: "warning", message: "Review", path: "manifest.toml" };
const fatal: Diagnostic = { code: "fatal", severity: "fatal", message: "Refused", path: "manifest.toml" };
const valid: ValidateResult = { ...read, valid: true, diagnostics: [warning], includedFiles: [], depManifests: read.deps, missingIncludes: [] };
const lint: LintResult = { ...read, clean: false, rules: LINT_RULES, includedFiles: [], depManifests: read.deps, missingIncludes: [],
	findings: [{ rule: "dangling-required-capability", severity: "warning", id: "root/action", bundleId: "root", message: "Missing capability" }] };
const written = { output: "output.toml", validationSkipped: false, valid: true, diagnostics: [] };
const context: OperationContext = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
function services(overrides: Partial<ValidationFileServices> = {}): ValidationFileServices {
	return { validate: vi.fn(async () => valid), lint: vi.fn(async () => lint), patch: vi.fn(async () => ({ result: written, ok: true })),
		delta: vi.fn(async () => { throw new Error("unexpected delta"); }),
		deltaExport: vi.fn(async () => { throw new Error("unexpected delta export"); }), ...overrides };
}

it("returns typed values and full rejected results, never CLI statuses", async () => {
	const refused = { ...valid, valid: false, diagnostics: [fatal] };
	const source = services({ validate: vi.fn(async () => refused) });
	const outcome = await createValidationFileOperations(source).validate.run(read, context);
	expect(outcome).toEqual({ kind: "rejected", code: "fatal_diagnostics", message: "Manifest has fatal diagnostics.", result: refused });
	if (outcome.kind === "rejected") { expectTypeOf(outcome.code).toEqualTypeOf<"fatal_diagnostics">(); expectTypeOf(outcome.result).toEqualTypeOf<ValidateResult>(); }
	expect(source.validate).toHaveBeenCalledExactlyOnceWith(read, context.signal);
	expect(await createValidationFileOperations(services()).validate.run(read, context)).toEqual({ kind: "ok", value: valid });
});

it.each(["human", "jsonl", "toon"] as const)("keeps validation output and next-step hints in %s", async format => {
	const source = services(), io = collect();
	const code = await runCli(["--format", format, "validate", read.path, "--dep", "dep.toml"], io.io, undefined, undefined, { fileServices: source });
	expect(code).toBe(0); expect(source.validate).toHaveBeenCalledWith(read, expect.any(AbortSignal));
	if (format === "jsonl") expect(io.out.map(line => JSON.parse(line))).toEqual([{ kind: "validate_result", ...valid }]);
	if (format === "human") expect(io.out.join("\n")).toContain("sk lint manifest.toml --bundle --dep dep.toml");
	expect(io.out.join("\n")).not.toContain("operation_result");
});

it("renders fatal validation and patch refusal without losing diagnostics", async () => {
	const refused = { ...valid, valid: false, diagnostics: [fatal] };
	const patch = { ...written, valid: false, diagnostics: [warning] };
	const source = services({ validate: async () => refused, patch: async () => ({ ok: false, result: patch }) });
	for (const [argv, record] of [
		[["validate", "manifest.toml"], { kind: "validate_result", ...refused }],
		[["patch", "manifest.toml", "--op", "add", "--json", "{}", "--output", "output.toml"], { kind: "patch_result", ...patch }],
	] as const) {
		const io = collect(); expect(await runCli(["--format", "jsonl", ...argv], io.io, undefined, undefined, { fileServices: source })).toBe(2);
		expect(io.out.map(line => JSON.parse(line))).toEqual([record]);
	}
	const human = collect();
	await runCli(["--format", "human", "validate", "manifest.toml"], human.io, undefined, undefined, { fileServices: source });
	expect(human.out.join("\n")).toContain("validation fatal");
});

it.each([false, true])("strict lint excludes dependency-only findings when clean=%s", async clean => {
	const result = { ...lint, clean };
	const source = services({ lint: async () => result });
	const advisory = collect(), strict = collect();
	expect(await runCli(["--format", "json", "lint", "manifest.toml"], advisory.io, undefined, undefined, { fileServices: source })).toBe(0);
	expect(await runCli(["--format", "json", "lint", "manifest.toml", "--strict"], strict.io, undefined, undefined, { fileServices: source })).toBe(clean ? 0 : 3);
	expect(strict.out).toEqual(advisory.out);
	expect(JSON.parse(strict.out[0]!)).toEqual({ kind: "lint_result", ...result });
	const outcome = await createValidationFileOperations(source).lint.run(read, context);
	if (outcome.kind === "ok") expect(outcome.findings).toHaveLength(clean ? 0 : 1);
});

it.each(["[]", "null", "7", "broken"])("rejects patch payload %s before invoking any effect", async payload => {
	const source = services(), io = collect();
	expect(await runCli(["--format", "json", "patch", "manifest.toml", "--op", "add", "--json", payload, "--output", "out"], io.io, undefined, undefined, { fileServices: source })).toBe(1);
	expect(source.patch).not.toHaveBeenCalled(); expect(JSON.parse(io.out[0]!)).toMatchObject({ kind: "error", scope: "usage" });
});

it("validates direct payloads and pre-abort before any service call", async () => {
	const source = services(), operations = createValidationFileOperations(source);
	await expect(operations.patch.run({ path: "in", op: "add", output: "out", noValidate: false, payload: [] } as never, context)).rejects.toMatchObject({ toolName: "patch" });
	const controller = new AbortController(); controller.abort();
	await expect(operations.validate.run(read, { ...context, signal: controller.signal })).rejects.toMatchObject({ reason: "aborted" });
	expect(source.patch).not.toHaveBeenCalled(); expect(source.validate).not.toHaveBeenCalled();
	if (false) {
		// @ts-expect-error file operation params retain schema inference
		operations.validate.run({ ...read, bundle: "yes" }, context);
		// @ts-expect-error none operations receive no connected world grant
		operations.validate.run(read, { ...context, world: {} });
	}
});

it("types file failures while preserving the previous CLI infrastructure record", async () => {
	const failure = new Error("ENOENT: supplied missing include");
	const source = services({ validate: async () => { throw failure; } });
	await expect(createValidationFileOperations(source).validate.run(read, context)).rejects.toMatchObject({ reason: "filesystem", message: failure.message, cause: failure });
	const io = collect();
	expect(await runCli(["--format", "json", "validate", "manifest.toml"], io.io, undefined, undefined, { fileServices: source })).toBe(1);
	expect(io.out.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "infra", message: failure.message }]);
});

it("cancels the service signal and restores its fake interrupt listener", async () => {
	let started!: () => void;
	const starting = new Promise<void>(resolve => { started = resolve; });
	const source = services({ validate: async (_, signal) => {
		started(); await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
		throw new OperationError("aborted", "Operation cancelled.");
	} });
	const listeners = new Set<() => void>(), io = collect();
	const running = runCli(["--format", "json", "validate", "manifest.toml"], io.io, undefined, undefined, { fileServices: source,
		invocation: { interrupts: { subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; } } } });
	await starting; expect(io.out).toEqual([]); for (const listener of listeners) listener();
	expect(await running).toBe(1); expect(listeners.size).toBe(0);
	expect(JSON.parse(io.out[0]!)).toEqual({ kind: "error", scope: "infra", message: "Operation cancelled." });
});


const delta: Awaited<ReturnType<ValidationFileServices["delta"]>> = {
	path: "delta.toml", against: ["root"], validation: valid,
	scaffoldHeaders: { bundles: [], warning: null },
	preservation: { basis: "Offline review", rows: [] },
	git: { status: "known", tracked: true, repoPath: "delta.toml", warning: null },
	regression: { gate: "live-delta-subset", gatePath: false, discoverable: false, specPath: "delta.toml", expectedGit: null,
		unkeyedKinds: [], specUnkeyedKinds: [], includesNeedExplicitSpec: false, note: "Review" },
	census: { regenerationNeeded: false, potentialAdditions: [], command: "just website-census", note: "Review" },
};
it.each(["human", "jsonl", "toon"] as const)("preserves all completed records, hints and exits in %s", async format => {
	const refused = { ...valid, valid: false, diagnostics: [fatal] }, refusedPatch = { ...written, valid: false, diagnostics: [warning] };
	const missingDelta = { ...delta, validation: { ...valid, missingIncludes: ["missing.toml"] } };
	const cases = [
		{ argv: ["validate", "manifest.toml"], source: services(), code: 0, record: { kind: "validate_result", ...valid },
			hint: "Next:\n  sk lint manifest.toml — check non-fatal authoring problems\n  sk inspect manifest.toml — review the bundle's populated row kinds" },
		{ argv: ["validate", "manifest.toml"], source: services({ validate: async () => refused }), code: 2, record: { kind: "validate_result", ...refused },
			hint: "Next:\n  sk docs --query 'validation fatal' — understand the first diagnostic\n  sk inspect manifest.toml — review the bundle's shape and includes" },
		{ argv: ["lint", "manifest.toml", "--strict"], source: services(), code: 3, record: { kind: "lint_result", ...lint },
			hint: 'Next:\n  sk docs --query "lint findings" — review authoring guidance for these findings\n  sk validate manifest.toml — confirm the bundle still passes fatal validation' },
		{ argv: ["lint", "manifest.toml", "--strict"], source: services({ lint: async () => ({ ...lint, clean: true }) }), code: 0, record: { kind: "lint_result", ...lint, clean: true },
			hint: "Next:\n  sk validate manifest.toml — confirm fatal validation is also clean\n  sk inspect manifest.toml — review the bundle's populated row kinds" },
		{ argv: ["patch", "manifest.toml", "--op", "add", "--json", "{}", "--output", "output.toml"], source: services(), code: 0, record: { kind: "patch_result", ...written },
			hint: "Next:\n  sk validate output.toml — check the written manifest\n  sk inspect output.toml — review its populated row kinds" },
		{ argv: ["patch", "manifest.toml", "--op", "add", "--json", "{}", "--output", "output.toml"], source: services({ patch: async () => ({ ok: false, result: refusedPatch }) }), code: 2, record: { kind: "patch_result", ...refusedPatch },
			hint: 'Next:\n  sk docs --query "manifest validation" — understand why nothing was written\n  sk inspect manifest.toml — review the source manifest' },
		{ argv: ["delta", "inspect", "delta.toml", "--against", "root"], source: services({ delta: async () => delta }), code: 0, record: { kind: "delta_inspect_result", ...delta } },
		{ argv: ["delta", "inspect", "delta.toml", "--against", "root"], source: services({ delta: async () => missingDelta }), code: 2, record: { kind: "delta_inspect_result", ...missingDelta } },
	];
	for (const test of cases) {
		const actual = collect(), expected = collect(), sink = createRecordIo(expected.io, format);
		if (test.code === 2) {
			if (test.argv[0] === "validate") sink.rejected?.("fatal_diagnostics", "Manifest has fatal diagnostics.");
			else if (test.argv[0] === "patch") sink.rejected?.("validation_refused", "Patched manifest failed validation; nothing was written.");
			else sink.rejected?.("invalid_context", "Delta context has fatal diagnostics or missing includes.");
		}
		sink.record(test.record); if (test.hint) sink.hint(test.hint);
		expect(await runCli(["--format", format, ...test.argv], actual.io, undefined, undefined, { fileServices: test.source })).toBe(test.code);
		expect(actual.out).toEqual(expected.out); expect(actual.err).toEqual(expected.err);
	}
});
