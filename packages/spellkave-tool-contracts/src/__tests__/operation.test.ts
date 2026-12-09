import { describe, expect, expectTypeOf, it } from "vitest";
import { Type } from "typebox";
import { build } from "esbuild";
import { defineOperation, OperationError, ToolArgumentValidationError, type OperationContext, type OperationOutcome } from "../operation.ts";
import { createMemoryOperationHost } from "../operation-testing.ts";
import { ToolArgumentValidationError as RuntimeValidationError } from "../runtime/index.ts";

export const context: OperationContext = {
	signal: new AbortController().signal, config: {},
	host: createMemoryOperationHost(),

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
		else { expectTypeOf(outcome.code).toEqualTypeOf<never>();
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
	it("bundles the operation subpath for browsers without world-model, the roster or runtime", async () => {
		const result = await build({ entryPoints: ["../operation.ts", "../operation-testing.ts"].map(file => new URL(file, import.meta.url).pathname), outdir: "unused", bundle: true, platform: "browser", write: false, metafile: true });
		const files = Object.keys(result.metafile!.inputs);
		expect(files.some(file => /(?:node:|world-model|roster|schema-registry|runtime\/)/.test(file))).toBe(false);
	});
});

const connection = { url: "offline", db: "fixture", profile: undefined };
it("grants none without leaking a supplied connection", async () => {
	const operation = defineOperation({ world: "none", name: "files", description: "Files", parameters: Type.Object({}), async run(_, ctx) {
		expect("world" in ctx).toBe(false);
		if (false) {
			// @ts-expect-error a none operation cannot reach a connection
			ctx.world.connection;
		}
		return { kind: "ok" as const, value: true };
	} });
	expect("requiredCapabilities" in operation).toBe(false);
	await operation.run({}, { ...context, world: { kind: "per-call", connection, client: {} } } as never);
});
it.each(["per-call", "session"] as const)("grants only the declared %s lifetime through the capability gate", async world => {
	const operation = defineOperation({ world, name: "connected", description: "Read world", parameters: Type.Object({}), async run(_, ctx) {
		expect(ctx.world.kind).toBe(world);
		expect(ctx.world.connection).toEqual(connection);
		if (false) {
			// @ts-expect-error raw credentials are not part of a world grant
			ctx.world.connection.token;
		}
		return { kind: "ok" as const, value: ctx.world.connection.db };
	} });
	expect("requiredCapabilities" in operation).toBe(false);
	const grant = world === "per-call"
		? { ...context, world: { kind: "per-call" as const, connection: { ...connection, token: "do-not-forward" }, client: {} } }
		: { ...context, world: { kind: "session" as const, connection: { ...connection, token: "do-not-forward" }, client: {} } };
	expect(await operation.run({}, grant)).toEqual({ kind: "ok", value: "fixture" });
	await expect(operation.run({}, context as never)).rejects.toMatchObject({ name: "ToolCapabilityUnavailableError", capability: "world" });
	const wrong = world === "session" ? "per-call" : "session";
	await expect(operation.run({}, { ...context, world: { kind: wrong, connection, client: {} } } as never)).rejects.toMatchObject({ capability: "world" });
});

it("requires an explicitly declared closed rejection vocabulary", async () => {
 const parameters = Type.Object({});
 const operation = defineOperation({ rejections: ["world_exists"] as const,
  world: "none", name: "start", description: "Start a world", parameters,
  async run() { return { kind: "rejected", code: "world_exists", message: "Already exists" }; },
 });
 expect(operation.rejections).toEqual(["world_exists"]);
 expect(await operation.run({}, context)).toEqual({ kind: "rejected", code: "world_exists", message: "Already exists" });
 const outcome = await operation.run({}, context);
 if (outcome.kind === "rejected") expectTypeOf(outcome.code).toEqualTypeOf<"world_exists">();
 if (false) {
  // @ts-expect-error no rejection vocabulary declared: the default is never
  defineOperation({ world: "none", name: "bad", description: "Bad", parameters, async run() { return { kind: "rejected", code: "invented", message: "no" }; } });
  // @ts-expect-error returning a different code cannot widen the declared tuple
  defineOperation({ world: "none", name: "bad", description: "Bad", parameters, rejections: ["world_exists"] as const, async run() { return { kind: "rejected", code: "other", message: "no" }; } });
  // @ts-expect-error codes outside the declared union cannot be returned
  const invalid: OperationOutcome<number, "world_exists"> = { kind: "rejected", code: "other", message: "no" };
  void invalid;
 }
});

it.each([undefined, ["world_exists"] as const])("throws on rejection codes outside the runtime declaration", async rejections => {
 const operation = defineOperation({
  world: "none", name: "bad", description: "Bad result", parameters: Type.Object({}),
  ...(rejections === undefined ? {} : { rejections }),
  async run() { return { kind: "rejected", code: "undeclared", message: "Bug" } as never; },
 });
 await expect(operation.run({}, context)).rejects.toThrow(TypeError);
});
