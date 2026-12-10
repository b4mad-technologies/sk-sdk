import { Compile } from "typebox/compile";
import { Check } from "typebox/value";
import type { TSchema } from "typebox";
import type { OperationConfigKey } from "@spellkave/tool-contracts/operation";

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function schemaKind(schema: unknown): string {
	if (!object(schema)) throw new TypeError("schema must be an object");
	if (["$ref", "oneOf", "allOf", "not", "if", "then", "else"].some(key => key in schema)) throw new TypeError("unsupported configuration schema composition");
	if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0 && schema.anyOf.every(member => object(member) && member.type === "string" && typeof member.const === "string")) return "string";
	if (typeof schema.type !== "string" || !["string", "integer", "number", "boolean"].includes(schema.type) ||
		["$ref", "anyOf", "oneOf", "allOf", "not", "if", "then", "else"].some(key => key in schema)) {
		throw new TypeError("schema must be String, Integer, Number, Boolean, or a union of string literals");
	}
	return schema.type as string;
}

/** Validate plugin-owned declarations before resolving any configured values. */
export function assertPluginConfigKeys(keys: unknown): asserts keys is readonly OperationConfigKey[] | undefined {
	if (keys === undefined) return;
	if (!Array.isArray(keys)) throw new TypeError("configKeys must be an array");
	const names = new Set<string>();
	for (const key of keys) {
		if (!object(key) || typeof key.name !== "string" || !key.name.split(".").every(part => /^[A-Za-z0-9_-]+$/.test(part) && !["__proto__", "prototype", "constructor"].includes(part))) throw new TypeError("configKeys names must be nonempty safe dotted TOML keys");
		if (names.has(key.name)) throw new TypeError(`duplicate config key ${key.name}`);
		names.add(key.name);
		if (typeof key.description !== "string" || !key.description.trim()) throw new TypeError(`${key.name}: description must be nonempty`);
		schemaKind(key.schema);
		const schema = key.schema as Record<string, unknown>;
		for (const property of ["minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"]) {
			if (property in schema && (typeof schema[property] !== "number" || !Number.isFinite(schema[property]))) throw new TypeError(`${key.name}: invalid ${property}`);
		}
		for (const property of ["minLength", "maxLength"]) if (typeof schema[property] === "number" && (!Number.isInteger(schema[property]) || schema[property] < 0)) throw new TypeError(`${key.name}: invalid ${property}`);
		if (typeof schema.multipleOf === "number" && schema.multipleOf <= 0) throw new TypeError(`${key.name}: invalid multipleOf`);
		if ("pattern" in schema) {
			if (typeof schema.pattern !== "string") throw new TypeError(`${key.name}: pattern must be a string`);
			new RegExp(schema.pattern);
		}
		Compile(key.schema as TSchema);
	}
}

/** Parse only for validation; callers keep the original string and its provenance. */
export function configValueMatchesSchema(schema: TSchema, value: string): boolean {
	try {
		const parsed: unknown = schemaKind(schema) === "string" ? value : JSON.parse(value);
		return Check(schema, parsed);
	} catch { return false; }
}
