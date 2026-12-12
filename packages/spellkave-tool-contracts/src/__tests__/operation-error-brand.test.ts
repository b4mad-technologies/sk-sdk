import { build } from "esbuild";
import { describe, expect, expectTypeOf, it } from "vitest";
import { isOperationError, isToolArgumentValidationError, OperationError, ToolArgumentValidationError } from "../operation.ts";

describe("operation error brands", () => {
	it("recognizes separately built and loaded package copies in both directions", async () => {
		const built = await build({ entryPoints: [new URL("../operation.ts", import.meta.url).pathname], bundle: true, write: false, format: "esm", platform: "browser" });
		const source = built.outputFiles[0]!.text;
		// Distinct URLs force independent module evaluations and constructor identities.
		const load = (copy: string): Promise<typeof import("../operation.ts")> => import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(source + `\n// ${copy}`).toString("base64")}`);
		const a = await load("a");
		const b = await load("b");
		expect(a.OperationError).not.toBe(b.OperationError);
		expect(a.ToolArgumentValidationError).not.toBe(b.ToolArgumentValidationError);
		for (const [producer, consumer] of [[a, b], [b, a]] as const) {
			const operation = new producer.OperationError("connection", "offline", { cause: "transport" });
			const validation = new producer.ToolArgumentValidationError("test", [{ path: "/id", message: "required" }]);
			expect(consumer.isOperationError(operation)).toBe(true);
			expect(operation instanceof consumer.OperationError).toBe(true);
			expect(consumer.isToolArgumentValidationError(validation)).toBe(true);
			expect(validation instanceof consumer.ToolArgumentValidationError).toBe(true);
			class ConnectionError extends consumer.OperationError {}
			class ArgumentError extends consumer.ToolArgumentValidationError {}
			expect(operation instanceof ConnectionError).toBe(false);
			expect(validation instanceof ArgumentError).toBe(false);
			const child = new ConnectionError("connection", "offline");
			expect(child instanceof ConnectionError).toBe(true);
			expect(child instanceof producer.OperationError).toBe(true);
			const invalid = new ArgumentError("test", []);
			expect(invalid instanceof ArgumentError).toBe(true);
			expect(invalid instanceof producer.ToolArgumentValidationError).toBe(true);
		}
	});

	it("requires brands and every promised field", () => {
		const operation = { [Symbol.for("@spellkave/tool-contracts/OperationError")]: true, name: "OperationError", message: "offline", reason: "connection" };
		const validation = { [Symbol.for("@spellkave/tool-contracts/ToolArgumentValidationError")]: true, name: "ToolArgumentValidationError", message: "invalid", toolName: "test", issues: [{ path: "/id", message: "required" }] };
		for (const value of [null, undefined, 0, "error", new Error("offline"), { name: "OperationError", message: "offline", reason: "connection" }]) {
			expect(isOperationError(value)).toBe(false);
			expect(isToolArgumentValidationError(value)).toBe(false);
		}
		expect(isOperationError(operation)).toBe(true);
		for (const fields of [{ reason: "other" }, { reason: undefined }, { message: 1 }, { name: "Error" }, { stack: 1 }]) expect(isOperationError({ ...operation, ...fields })).toBe(false);
		expect(isToolArgumentValidationError(validation)).toBe(true);
		for (const fields of [{ toolName: undefined }, { issues: null }, { issues: [null] }, { issues: new Array(1) }, { issues: [{ path: 1, message: "required" }] }, { issues: [{ path: "/id" }] }, { message: undefined }]) expect(isToolArgumentValidationError({ ...validation, ...fields })).toBe(false);
		expect(isToolArgumentValidationError({ name: validation.name, message: validation.message, toolName: "test", issues: [] })).toBe(false);
		expect(isOperationError(validation)).toBe(false);
		expect(isToolArgumentValidationError(operation)).toBe(false);
	});

	it("narrows unknown values and keeps brands out of JSON", () => {
		const operation: unknown = new OperationError("connection", "offline");
		if (!isOperationError(operation)) throw new Error("missing operation brand");
		expectTypeOf(operation).toEqualTypeOf<OperationError>();
		expectTypeOf(operation.reason).toEqualTypeOf<OperationError["reason"]>();
		const validation: unknown = new ToolArgumentValidationError("test", []);
		if (!isToolArgumentValidationError(validation)) throw new Error("missing validation brand");
		expectTypeOf(validation).toEqualTypeOf<ToolArgumentValidationError>();
		expect(isOperationError(JSON.parse(JSON.stringify(operation)))).toBe(false);
		expect(isToolArgumentValidationError(JSON.parse(JSON.stringify(validation)))).toBe(false);
	});
});
