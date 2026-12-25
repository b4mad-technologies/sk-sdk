import { Type } from "typebox";
import { describe, expect, it } from "vitest";

import { TOOL_CONTRACTS } from "../metadata";
import { toolArgumentIssues } from "../operation-errors";
import { AUTHOR_TOOL_CONTRACTS, PLAYER_TOOL_CONTRACTS } from "../roster";

/**
 * AUTHOR object schemas that accept any key, as "<tool> <schema path>" (an empty path is
 * the parameter root). Except for spellkave_docs, each is a map whose keys are data.
 */
const OPEN_AUTHOR_OBJECTS: Record<string, string> = {
	// Served unchanged as the public docs tool of the hosted player MCP connector.
	"spellkave_docs ": "the public docs connector shares this schema",
	"spellkave_eval .facts": "fact names chosen by the caller",
	"spellkave_define_consequence .frame_writes[]|0": "one frame-write object; its arm decides the keys",
	"spellkave_define_action_verb .consequence.frame_writes[]|0": "one frame-write object; its arm decides the keys",
	"spellkave_set_metadata .updates[]|2.value": "open metadata value",
	"spellkave_write_rows .rows[]": "row columns come from the manifest schema of `kind`",
	"spellkave_write_rows .also[].rows[]": "row columns come from the manifest schema of that entry's `kind`",
	"spellkave_can_i .args": "action arguments chosen by the action",
	"spellkave_render_scene .package": "scene package document",
	"spellkave_render_scene .values": "scene parameter values",
	"spellkave_stage_scene .plan": "rendered scene plan document",
};

type SchemaNode = Record<string, unknown>;

/** Every object schema below `node` that does not set `additionalProperties: false`. */
function openObjects(node: unknown, path: string, out: string[]): string[] {
	if (node === null || typeof node !== "object") return out;
	const schema = node as SchemaNode;
	if (schema.type === "object" && schema.additionalProperties !== false) out.push(path);
	for (const [key, child] of Object.entries((schema.properties as SchemaNode | undefined) ?? {}))
		openObjects(child, `${path}.${key}`, out);
	if (schema.items !== undefined) openObjects(schema.items, `${path}[]`, out);
	for (const [index, arm] of ((schema.anyOf as unknown[] | undefined) ?? []).entries())
		openObjects(arm, `${path}|${index}`, out);
	return out;
}

/**
 * OpenAI-backed hosts reject a tool whose `parameters` root is an anyOf/oneOf
 * union, and tool hosts forward our TypeBox schema verbatim — a union root took down
 * every prompt that carried the AUTHOR roster (sk-jay0.7.90). Unions below the
 * root are fine; only the root is constrained.
 */
describe("tool parameter roots", () => {
	const serialised = TOOL_CONTRACTS.map((contract) => ({
		name: contract.name,
		schema: JSON.parse(JSON.stringify(contract.parameters)) as Record<string, unknown>,
	}));

	it.each(PLAYER_TOOL_CONTRACTS)("rejects unknown keys on $name", ({ parameters }) => {
		expect(parameters).toHaveProperty("additionalProperties", false);
	});

	it("exposes every live contract as a plain object root", () => {
		const offenders = serialised.filter(
			({ schema }) =>
				schema.type !== "object" ||
				schema.anyOf !== undefined ||
				schema.oneOf !== undefined ||
				schema.allOf !== undefined,
		);
		expect(offenders.map(({ name }) => name)).toEqual([]);
	});
});

describe("AUTHOR parameter objects", () => {
	it("reject unknown keys everywhere except the listed open maps", () => {
		const open = AUTHOR_TOOL_CONTRACTS.flatMap((contract) =>
			openObjects(JSON.parse(JSON.stringify(contract.parameters)), "", []).map(
				(path) => `${contract.name} ${path}`,
			),
		);
		expect(open.sort()).toEqual(Object.keys(OPEN_AUTHOR_OBJECTS).sort());
	});
});

describe("argument issues", () => {
	const schema = Type.Object(
		{
			count: Type.Integer({ minimum: 1 }),
			nested: Type.Object({ id: Type.String() }, { additionalProperties: false }),
		},
		{ additionalProperties: false },
	);

	it("name each unknown key, escaped as a JSON pointer", () => {
		expect(toolArgumentIssues(schema, { count: 1, nested: { id: "a", "x/y": 1 }, extra: true, other: 2 }))
			.toEqual([
				{ path: "/extra", message: "is not a parameter of this tool" },
				{ path: "/other", message: "is not a parameter of this tool" },
				{ path: "/nested/x~1y", message: "is not a parameter of this tool" },
			]);
	});

	it("keep the TypeBox path and message for other findings", () => {
		expect(toolArgumentIssues(schema, { count: 1.5, nested: { id: "a" } })).toEqual([
			{ path: "/count", message: "must be integer" },
		]);
		expect(toolArgumentIssues(schema, { count: 2, nested: { id: "a" } })).toEqual([]);
	});
});
