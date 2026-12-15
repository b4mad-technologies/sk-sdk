// Shared inputs, independent of adapter implementation. Every adapter runs the
// same schema and outcome cases; operation-specific behavior belongs elsewhere.
import { Type, type TSchema } from "typebox";
import { describe, expect, it } from "vitest";
import { defineOperation, OperationError, type Operation, type OperationContext, type OperationOutcome, type OperationWorldNeed } from "../../packages/spellkave-tool-contracts/src/operation.ts";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";

export const schemaCases = [
	{ name: "empty", properties: {}, valid: {}, invalid: null, argv: [] },
	{ name: "scalars", properties: { text: Type.String({ minLength: 1, maxLength: 10, pattern: "^[a-z]+$" }), count: Type.Integer({ minimum: 1, maximum: 5 }), ratio: Type.Number({ exclusiveMinimum: 0, maximum: 1 }), enabled: Type.Boolean() }, valid: { text: "hello", count: 2, ratio: 0.5, enabled: false }, invalid: { text: "", count: 1.5, ratio: "bad", enabled: true }, argv: ["--text", "hello", "--count", "2", "--ratio", "0.5", "--no-enabled"] },
	{ name: "literals", properties: { mode: Type.Union([Type.Literal("a"), Type.Literal("b")]), fixed: Type.Literal(7), absent: Type.Null() }, valid: { mode: "b", fixed: 7, absent: null }, invalid: { mode: "c", fixed: 8, absent: false }, argv: ["--mode", "b", "--fixed", "7", "--absent", "null"] },
	{ name: "optional", properties: { required: Type.String(), omitted: Type.Optional(Type.Integer({ default: 3 })) }, valid: { required: "set" }, invalid: {}, argv: ["--required", "set"] },
	{ name: "lists", properties: { tags: Type.Array(Type.String(), { minItems: 1, maxItems: 3 }), numbers: Type.Array(Type.Number()), ints: Type.Array(Type.Integer()) }, valid: { tags: ["a", "b"], numbers: [1, 0.5], ints: [1, 2] }, invalid: { tags: [1], numbers: ["1"], ints: [0.5] }, argv: ["--tags", "a", "--tags", "b", "--numbers", "1,0.5", "--ints", "[1,2]"] },
	{ name: "structured", properties: { nested: Type.Object({ id: Type.String() }, { additionalProperties: false }), rows: Type.Array(Type.Object({ n: Type.Number() })), dictionary: Type.Record(Type.String(), Type.Boolean()) }, valid: { nested: { id: "x" }, rows: [{ n: 1 }], dictionary: { x: false } }, invalid: { nested: { id: 2 }, rows: [], dictionary: { x: "bad" } }, argv: ["--nested", '{"id":"x"}', "--rows", '[{"n":1}]', "--dictionary", '{"x":false}'] },
	{ name: "unions", properties: { nullable: Type.Union([Type.String(), Type.Null()]), choice: Type.Union([Type.Object({ kind: Type.Literal("a"), a: Type.Integer() }), Type.Object({ kind: Type.Literal("b"), b: Type.Boolean() })]), source: Type.Union([Type.String(), Type.Object({ id: Type.String() })]) }, valid: { nullable: null, choice: { kind: "b", b: true }, source: { id: "x" } }, invalid: { nullable: 2, choice: { kind: "b", b: 1 }, source: [] }, argv: ["--nullable", "null", "--choice", '{"kind":"b","b":true}', "--source", '{"id":"x"}'] },
	{ name: "tuple", properties: { pair: Type.Tuple([Type.String(), Type.Integer()]) }, valid: { pair: ["x", 2] }, invalid: { pair: [1] }, argv: ["--pair", '["x",2]'] },
	{ name: "open", properties: { value: Type.Unknown(), dictionary: Type.Record(Type.String(), Type.Unknown()) }, valid: { value: [1, null, { x: true }], dictionary: { a: 1, b: null } }, invalid: {}, argv: ["--value", '[1,null,{"x":true}]', "--dictionary", '{"a":1,"b":null}'] },
	{ name: "format", properties: { id: Type.String({ format: "uuid" }) }, valid: { id: "00000000-0000-4000-8000-000000000001" }, invalid: { id: "not-a-uuid" }, argv: ["--id", "00000000-0000-4000-8000-000000000001"] },
] as const;

export const value = { content: [{ type: "text" as const, text: "Answer" }], details: { ok: true, nested: { count: 2 } } };
export const refusal = { content: [{ type: "text" as const, text: "Refused" }], details: { ok: false, code: "rejected", message: "Not permitted" } };
export type Value = typeof value | typeof refusal;
export type Probe = Operation<TSchema, Value, OperationWorldNeed, unknown, "rejected">;
export const context = (signal: AbortSignal = new AbortController().signal): OperationContext => ({ host: createMemoryOperationHost(), config: {}, signal });
export function probe(parameters: TSchema, world: OperationWorldNeed, body: (params: any, ctx: OperationContext<OperationWorldNeed>) => Promise<OperationOutcome<Value, "rejected">>): Probe {
	return defineOperation({ name: "probe", description: "Adapter conformance probe", world, parameters, rejections: ["rejected"] as const, run: body });
}
export interface Observation { status: "ok" | "rejected" | "error"; value?: unknown; error?: unknown }
export interface Harness {
	readonly unsupportedShapes?: readonly string[];
	call(operation: Probe, params: unknown, options?: { argv?: readonly string[]; signal?: AbortSignal; progress?: (event: { message: string }) => void }): Promise<Observation>;
}
export function adapterConformance(name: string, harness: Harness) {
	describe(`${name} generic adapter conformance`, () => {
		for (const shape of schemaCases) {
			const parameters = Type.Object(shape.properties, { additionalProperties: false });
			it(`${harness.unsupportedShapes?.includes(shape.name) ? "bounds unsupported" : "preserves"} ${shape.name} from schema to body`, async () => {
				let received: unknown;
				const operation = probe(parameters, "none", async params => { received = params; return { kind: "ok", value }; });
				const result = await harness.call(operation, shape.valid, { argv: shape.argv });
				if (harness.unsupportedShapes?.includes(shape.name)) {
					expect(result).toMatchObject({ status: "error", error: { code: -32603, message: "Internal server error" } });
					expect(received).toBeUndefined(); return;
				}
				expect(result).toMatchObject({ status: "ok", value });
				expect(received).toEqual(shape.valid);
			});
			it(`refuses invalid ${shape.name} before body`, async () => {
				let called = false;
				const operation = probe(parameters, "none", async () => { called = true; return { kind: "ok", value }; });
				expect((await harness.call(operation, shape.invalid)).status).toBe("error");
				expect(called).toBe(false);
			});
		}
		for (const world of ["none", "per-call", "session"] as const) {
			it(`${world}: success, world rejection and thrown infrastructure failure stay distinct`, async () => {
				for (const kind of ["ok", "rejected", "error"] as const) {
					const operation = probe(Type.Object({}), world, async (_, ctx) => {
						expect(ctx.world?.kind).toBe(world === "none" ? undefined : world);
						if (kind === "error") throw new OperationError("connection", "Offline");
						return kind === "ok" ? { kind, value } : { kind, code: "rejected", message: "Not permitted", result: refusal };
					});
					const result = await harness.call(operation, {});
					expect(result.status).toBe(kind);
					if (kind === "ok") expect(result.value).toEqual(value);
				}
			});
			it(`${world}: pre-abort refuses body; in-flight abort reaches body`, async () => {
				let calls = 0;
				const operation = probe(Type.Object({}), world, async (_, ctx) => {
					calls++;
					ctx.progress?.({ message: "Working" });
					if (!ctx.signal.aborted) await new Promise<void>(resolve => ctx.signal.addEventListener("abort", () => resolve(), { once: true }));
					throw new OperationError("aborted", "Cancelled");
				});
				expect((await harness.call(operation, {}, { signal: AbortSignal.abort() })).status).toBe("error");
				expect(calls).toBe(0);
				const controller = new AbortController();
				const events: string[] = [];
				const result = await harness.call(operation, {}, { signal: controller.signal, progress(event) { events.push(event.message); controller.abort(); } });
				expect(result.status).toBe("error"); expect(calls).toBe(1); expect(events).toEqual(["Working"]);
			});
			it(`${world}: progress is separate from the final value`, async () => {
				const events: string[] = [];
				const operation = probe(Type.Object({}), world, async (_, ctx) => { ctx.progress?.({ message: "Working" }); return { kind: "ok", value }; });
				expect(await harness.call(operation, {}, { progress: event => { events.push(event.message); } })).toEqual({ status: "ok", value });
				expect(events).toEqual(["Working"]);
			});
		}
	});
}
