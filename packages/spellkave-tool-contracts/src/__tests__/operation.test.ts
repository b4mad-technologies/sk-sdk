import { describe, expect, expectTypeOf, it } from "vitest";
import { Type } from "typebox";
import { build } from "esbuild";
import { defineOperation, OperationError, ToolArgumentValidationError, type OperationContext, type OperationOutcome } from "../operation.ts";
import { ToolArgumentValidationError as RuntimeValidationError } from "../runtime/index.ts";

export const context: OperationContext = {
	signal: new AbortController().signal, config: {},
	host: { cwd: "/memory", env: {}, now: () => 0, readFile: () => null, exists: () => false, writeFile() {}, run: async () => ({ status: 0, stdout: "", stderr: "" }) },

};

describe("operation contract", () => {
	it("infers schema parameters and narrows a closed outcome", async () => {
		const operation = defineOperation({ world: "none",
			name: "count", description: "Count characters", parameters: Type.Object({ text: Type.String() }),
			async run(params) {
				expectTypeOf(params).toEqualTypeOf<{ text: string }>();
				return { kind: "ok" as const, value: params.text.length };
			},
		});
		const outcome = await operation.run({ text: "abc" }, context);
		expectTypeOf(outcome).toEqualTypeOf<OperationOutcome<number>>();
		if (outcome.kind === "ok") { expectTypeOf(outcome.value).toEqualTypeOf<number>(); expect(outcome.value).toBe(3); }
		else { expectTypeOf(outcome.code).toExtend<string>();
			// @ts-expect-error rejected has no value
			outcome.value; }
		if (false) {
			// @ts-expect-error schema parameters must stay strings
			await operation.run({ text: 1 }, context);
			// @ts-expect-error rejection codes are closed
			const invalid: OperationOutcome<number> = { kind: "rejected", code: "invented", message: "no" };
			void invalid;
		}
		await expect(operation.run({ text: 1 } as never, context)).rejects.toBeInstanceOf(RuntimeValidationError);
		expect(RuntimeValidationError).toBe(ToolArgumentValidationError);
	});
	it("throws typed cancellation before calling the body", async () => {
		const operation = defineOperation({ world: "none", name: "noop", description: "No effect", parameters: Type.Object({}), async run() { throw new Error("body called"); } });
		await expect(operation.run({}, { ...context, signal: AbortSignal.abort() })).rejects.toMatchObject({ reason: "aborted" });
		expect(new OperationError("process", "failed")).toBeInstanceOf(Error);
	});
	it("bundles the operation subpath for browsers without the roster or runtime", async () => {
		const result = await build({ entryPoints: [new URL("../operation.ts", import.meta.url).pathname], bundle: true, platform: "browser", write: false, metafile: true });
		const files = Object.keys(result.metafile!.inputs);
		expect(files.some(file => /(?:roster|schema-registry|runtime\/)/.test(file))).toBe(false);
	});
});

const connection = { url: "offline", db: "fixture", token: undefined, profile: undefined };
it("grants none without leaking a supplied connection", async () => {
	const operation = defineOperation({ world: "none", name: "files", description: "Files", parameters: Type.Object({}), async run(_, ctx) {
		expect("world" in ctx).toBe(false);
		if (false) {
			// @ts-expect-error a none operation cannot reach a connection
			ctx.world.connection;
		}
		return { kind: "ok" as const, value: true };
	} });
	expect(operation.requiredCapabilities).toEqual([]);
	await operation.run({}, { ...context, world: { kind: "per-call", connection, client: {} } } as never);
});
it.each(["per-call", "session"] as const)("grants only the declared %s lifetime through the capability gate", async world => {
	const operation = defineOperation({ world, name: "connected", description: "Read world", parameters: Type.Object({}), async run(_, ctx) {
		expect(ctx.world.kind).toBe(world);
		return { kind: "ok" as const, value: ctx.world.connection.db };
	} });
	expect(operation.requiredCapabilities).toEqual(["world"]);
	const grant = world === "per-call"
		? { ...context, world: { kind: "per-call" as const, connection, client: {} } }
		: { ...context, world: { kind: "session" as const, connection, client: {} } };
	expect(await operation.run({}, grant)).toEqual({ kind: "ok", value: "fixture" });
	await expect(operation.run({}, context as never)).rejects.toMatchObject({ name: "ToolCapabilityUnavailableError", capability: "world" });
	const wrong = world === "session" ? "per-call" : "session";
	await expect(operation.run({}, { ...context, world: { kind: wrong, connection, client: {} } } as never)).rejects.toMatchObject({ capability: "world" });
});
