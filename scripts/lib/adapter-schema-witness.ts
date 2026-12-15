import { Check } from "typebox/value";
import type { TSchema } from "typebox";

/** A schema-driven wire witness, never an operation-specific parameter fixture. */
export function schemaWitness(schema: TSchema): unknown {
	const s = schema as Record<string, any>;
	if ("const" in s) return s.const;
	if ("default" in s) return structuredClone(s.default);
	if (s.anyOf) {
		for (const member of s.anyOf) { try { const value = schemaWitness(member); if (Check(schema, value)) return value; } catch {} }
		throw new Error("No witness for union");
	}
	switch (s.type) {
		case "object": return Object.fromEntries((s.required ?? []).map((key: string) => [key, schemaWitness(s.properties[key])]));
		case "array": return Array.isArray(s.items) ? s.items.map(schemaWitness) : Array.from({ length: s.minItems ?? 0 }, () => schemaWitness(s.items));
		case "string": {
			const size = Math.max(s.minLength ?? 0, 1);
			const candidates = ["", "1", "fixture", "00000000-0000-4000-8000-000000000001", "a".repeat(64), "a".repeat(size)];
			const value = candidates.find(value => Check(schema, value));
			if (value !== undefined) return value;
			throw new Error(`No string witness for ${JSON.stringify(schema)}`);
		}
		case "integer": case "number": return s.minimum ?? (s.exclusiveMinimum === undefined ? 0 : s.exclusiveMinimum + 1);
		case "boolean": return false;
		case "null": return null;
		default: return null;
	}
}
