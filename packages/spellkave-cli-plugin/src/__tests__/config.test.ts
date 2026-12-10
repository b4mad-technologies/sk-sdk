import { expect, it } from "vitest";
import { Type } from "typebox";
import { configValueMatchesSchema, defineGroup, definePlugin, validatePlugin } from "../index.ts";

const plugin = (schema: unknown, name = "example.value") => ({ package: "example", root: defineGroup({ name: "example", description: "Example", children: [] }), configKeys: [{ name, description: "Value", schema }] });
it.each([
	[Type.String({ minLength: 2, pattern: "^ok" }), "okay", "no"],
	[Type.Integer({ minimum: 1 }), "10", "1.5"],
	[Type.Number({ maximum: 2 }), "1.5", "3"],
	[Type.Boolean(), "false", "yes"],
	[Type.Union([Type.Literal("local"), Type.Literal("pool")]), "pool", "other"],
] as const)("validates supported schema %# while keeping the input string", (schema, accepted, rejected) => {
	expect(validatePlugin("example", plugin(schema)).configKeys?.[0]?.schema).toBe(schema);
	expect(configValueMatchesSchema(schema, accepted)).toBe(true);
	expect(configValueMatchesSchema(schema, rejected)).toBe(false);
});
it.each([Type.Object({}), Type.Array(Type.String()), Type.Null(), Type.Union([Type.String(), Type.Integer()]), { type: ["string"] }, { type: "string", minLength: "bad" }, { type: "string", pattern: "[" }, { $ref: "missing" }])("rejects unsupported or malformed declarations at plugin load %#", schema => {
	expect(() => validatePlugin("example", plugin(schema))).toThrow(/sk plugin example|plugin example/i);
});
it.each(["", "example..key", "example.__proto__", "constructor.key"])("rejects unsafe key %s", name => {
	expect(() => validatePlugin("example", plugin(Type.String(), name))).toThrow();
});
it("rejects duplicate declarations, non-array keys and missing descriptions", () => {
	const candidate = plugin(Type.String());
	expect(() => validatePlugin("example", { ...candidate, configKeys: [...candidate.configKeys, ...candidate.configKeys] })).toThrow(/duplicate/);
	expect(() => validatePlugin("example", { ...candidate, configKeys: {} })).toThrow(/array/);
	expect(() => validatePlugin("example", { ...candidate, configKeys: [{ name: "example.value", schema: Type.String() }] })).toThrow(/description/);
	const unchanged = definePlugin({ package: "empty", root: defineGroup({ name: "empty", description: "Empty", children: [] }) });
	expect(validatePlugin("empty", unchanged)).toBe(unchanged);
});
