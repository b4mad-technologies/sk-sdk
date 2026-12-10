import { beforeEach, expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
const effects = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), validate: vi.fn(), stat: vi.fn(), exec: vi.fn() }));
vi.mock("node:fs/promises", () => ({ readFile: effects.read, writeFile: effects.write, stat: effects.stat }));
vi.mock("node:child_process", () => {
	const execFile = Object.assign(() => { throw new Error("Use async execution"); }, { [Symbol.for("nodejs.util.promisify.custom")]: effects.exec });
	return { execFile };
});
vi.mock("@spellkave/world-manifest", async original => ({ ...await original<object>(), validateManifestToml: effects.validate }));
import { nodeValidationFileServices, nodeRenderingFileServices } from "../file-operation-services.ts";
import { createValidationFileOperations, createRenderingFileOperations } from "../file-operations.ts";

const manifest = `#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"
[[bundles]]
bundle_id = "demo"
display_name = "Demo"
author = "Test"
version = "1.0.0"
`;
const context: OperationContext = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
const patch = { path: "manifest.toml", op: "add-object-state-definition", payload: { state_id: "demo/lit", bundle_id: "demo", display_name: "Lit" }, output: "out.toml", noValidate: false };
beforeEach(() => {
	vi.resetAllMocks(); effects.read.mockResolvedValue(manifest); effects.validate.mockReturnValue([]);
	effects.exec.mockResolvedValue({ stdout: "/repo\n", stderr: "" }); effects.stat.mockResolvedValue({ isDirectory: () => false });
});

it.each(["fatal", "warning"] as const)("patch %s validation refusal makes zero writes", async severity => {
	const diagnostic = { code: "test", severity, message: "Refused" }; effects.validate.mockReturnValue([diagnostic]);
	const outcome = await createValidationFileOperations(nodeValidationFileServices).patch.run(patch, context);
	expect(outcome).toMatchObject({ kind: "rejected", code: "validation_refused", result: { valid: false, diagnostics: [diagnostic] } });
	expect(effects.write).not.toHaveBeenCalled();
});

it("patch success writes once after validation; waiver skips validation", async () => {
	const operation = createValidationFileOperations(nodeValidationFileServices).patch;
	expect((await operation.run(patch, context)).kind).toBe("ok");
	expect(effects.write).toHaveBeenCalledExactlyOnceWith("out.toml", expect.stringContaining('state_id = "demo/lit"'), "utf8");
	expect(effects.validate.mock.invocationCallOrder[0]).toBeLessThan(effects.write.mock.invocationCallOrder[0]!);
	effects.write.mockClear(); effects.validate.mockClear();
	expect(await operation.run({ ...patch, noValidate: true }, context)).toMatchObject({ kind: "ok", value: { validationSkipped: true } });
	expect(effects.validate).not.toHaveBeenCalled(); expect(effects.write).toHaveBeenCalledOnce();
});

it("cancellation during the source read prevents a patch write", async () => {
	let finish!: (value: string) => void;
	effects.read.mockReturnValue(new Promise<string>(resolve => { finish = resolve; }));
	const controller = new AbortController();
	const running = createValidationFileOperations(nodeValidationFileServices).patch.run(patch, { ...context, signal: controller.signal });
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	controller.abort(); finish(manifest); await rejected; expect(effects.write).not.toHaveBeenCalled();
});

it("keeps missing includes reported and delta context rejected", async () => {
	effects.read.mockImplementation(async (path: string) => {
		if (path.endsWith("missing.toml")) throw Object.assign(new Error("missing"), { code: "ENOENT" });
		return path === "delta.toml" ? manifest + '\n[[include]]\npath = "missing.toml"\n' : manifest;
	});
	effects.stat.mockResolvedValue({ isDirectory: () => true });
	const outcome = await createValidationFileOperations(nodeValidationFileServices).delta.run({ path: "delta.toml", roots: ["root"] }, context);
	expect(outcome).toMatchObject({ kind: "rejected", code: "invalid_context", result: { against: ["root/manifest.toml"], validation: { valid: true, missingIncludes: ["missing.toml"] } } });
	expect(effects.exec).toHaveBeenCalledWith("git", expect.any(Array), { signal: context.signal });
	expect(effects.write).not.toHaveBeenCalled();
});

it("wraps parse and write failures as typed filesystem errors without changing their messages", async () => {
	const operation = createValidationFileOperations(nodeValidationFileServices).patch;
	effects.read.mockResolvedValue("not valid TOML =");
	await expect(operation.run(patch, context)).rejects.toMatchObject({ reason: "filesystem" });
	expect(effects.write).not.toHaveBeenCalled();
	effects.read.mockResolvedValue(manifest); effects.write.mockRejectedValue(new Error("EACCES: supplied output failure"));
	await expect(operation.run(patch, context)).rejects.toMatchObject({ reason: "filesystem", message: "EACCES: supplied output failure" });
});


const jsonManifest = JSON.stringify({ schema_version: "1.0.0", bundles: [{ bundle_id: "demo", display_name: "Demo", author: "Test", version: "1.0.0" }] });
it("render validation refusal retains diagnostics and makes no write", async () => {
	effects.read.mockResolvedValue(jsonManifest);
	const diagnostic = { code: "fatal", severity: "fatal", path: "input.json", message: "Refused" };
	effects.validate.mockReturnValue([diagnostic]);
	const operation = createRenderingFileOperations(nodeRenderingFileServices).render;
	expect(await operation.run({ input: "input.json", output: "out.toml", noValidate: false }, context)).toMatchObject({
		kind: "rejected", code: "validation_refused", result: { valid: false, diagnostics: [diagnostic] },
	});
	expect(effects.write).not.toHaveBeenCalled();
});

it.each(["render", "mapRender"] as const)("cancellation during the %s input read prevents output writes", async name => {
	let finish!: (value: string) => void;
	effects.read.mockReturnValue(new Promise<string>(resolve => { finish = resolve; }));
	const controller = new AbortController(), invocation = { ...context, signal: controller.signal };
	const operations = createRenderingFileOperations(nodeRenderingFileServices);
	const running = name === "render"
		? operations.render.run({ input: "input.json", output: "out.toml", noValidate: false }, invocation)
		: operations.mapRender.run({ path: "manifest.toml", deps: [], bundle: false, output: "out.svg", format: "svg" }, invocation);
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	controller.abort(); finish(name === "render" ? jsonManifest : manifest); await rejected;
	expect(effects.write).not.toHaveBeenCalled();
});
