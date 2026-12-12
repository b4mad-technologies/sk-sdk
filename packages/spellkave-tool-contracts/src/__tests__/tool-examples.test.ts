import Ajv2020 from "ajv/dist/2020.js";
import { Check } from "typebox/value";
import { describe, expect, it } from "vitest";
import { TOOL_CONTRACTS, type ToolContract } from "../metadata";
import { TOOL_EXAMPLES_MAX, modelToolDescription } from "../tool-examples";

const ajv = new Ajv2020({ strictSchema: false, allErrors: true });

type Node = Record<string, unknown>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);

// The tool schemas admit unknown properties unless they say otherwise. An
// example must not rely on that: every object that declares its properties is
// closed here, so a misspelt or invented field fails.
function closed(node: unknown): unknown {
	if (Array.isArray(node)) return node.map(closed);
	if (!isNode(node)) return node;
	const copy = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, closed(value)]));
	if (isNode(copy.properties) && copy.additionalProperties === undefined && copy.patternProperties === undefined) {
		copy.additionalProperties = false;
	}
	return copy;
}

function strictErrors(tool: Pick<ToolContract, "parameters">, args: unknown): string[] {
	const validate = ajv.compile(closed(JSON.parse(JSON.stringify(tool.parameters))) as object);
	const errors = validate(args) ? [] : (validate.errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message}`);
	// The runtime validates with TypeBox; an example must pass that check too.
	if (!Check(tool.parameters, args)) errors.push("rejected by the runtime TypeBox check");
	return errors;
}

const withExamples = TOOL_CONTRACTS.filter((tool) => tool.examples?.length);

describe("tool examples", () => {
	it("are declared by the pilot tools", () => {
		expect(withExamples.map(({ name }) => name)).toEqual(
			expect.arrayContaining(["spellkave_place", "spellkave_explain"]),
		);
	});

	// Every example must be executed by an offline test. AUTHOR tools run offline against an
	// in-memory workspace (packages/spellkave-author-tools/src/__tests__/contract-examples.test.ts
	// fails for any declared example it does not run). PLAYER and DM tools act on a live world,
	// so their examples cannot be executed offline and are refused here.
	it("are declared only on AUTHOR tools, whose examples an offline test executes", () => {
		const refused = withExamples.filter((tool) => !tool.roles.includes("AUTHOR")).map(({ name }) => name);
		if (refused.length) {
			expect.fail(
				`${refused.join(", ")}: examples on PLAYER or DM tools are refused because no offline test can execute them. ` +
					"Remove the examples, or first add an offline harness for these tools and a runner in contract-examples.test.ts.",
			);
		}
	});

	it.each(withExamples.map((tool) => [tool.name, tool] as const))("%s has at most two examples", (_name, tool) => {
		expect(tool.examples!.length).toBeLessThanOrEqual(TOOL_EXAMPLES_MAX);
	});

	it.each(withExamples.flatMap((tool) => tool.examples!.map((example, index) => [`${tool.name} examples[${index}]`, tool, example.args] as const)))(
		"%s validates strictly against the tool's own schema",
		(_label, tool, args) => {
			expect(strictErrors(tool, args)).toEqual([]);
		},
	);

	it("the strict check rejects unknown and missing fields", () => {
		const explain = TOOL_CONTRACTS.find(({ name }) => name === "spellkave_explain")!;
		expect(strictErrors(explain, { kind: "role", id: "dm" })).toEqual([]);
		expect(strictErrors(explain, { kind: "role", id: "dm", extra: 1 })).not.toEqual([]);
		expect(strictErrors(explain, { id: "dm" })).not.toEqual([]);
		expect(strictErrors(explain, { kind: "table" })).toEqual([]);
		const place = TOOL_CONTRACTS.find(({ name }) => name === "spellkave_place")!;
		expect(strictErrors(place, { as: "entity", kind: "item", at: "a/b" })).toEqual([]);
		expect(strictErrors(place, { as: "entity", kind: "item", at: "a/b", placements: [] })).not.toEqual([]);
		expect(strictErrors(place, { kind: "item", at: "a/b" })).not.toEqual([]);
	});
});

describe("modelToolDescription", () => {
	it("is the prose description when a tool has no examples", () => {
		const tool = TOOL_CONTRACTS.find((candidate) => !candidate.examples)!;
		expect(modelToolDescription(tool)).toBe(tool.description);
	});

	it("appends one line per example description and one compact JSON line per call", () => {
		expect(modelToolDescription({
			description: "Explain one entry.",
			examples: [
				{ args: { kind: "role", id: "dm" }, description: "What the dm role grants." },
				{ args: { kind: "verb", id: "explain" }, description: "A tool by its short name." },
			],
		})).toBe([
			"Explain one entry.",
			"",
			"Examples:",
			"- What the dm role grants.",
			"  {\"kind\":\"role\",\"id\":\"dm\"}",
			"- A tool by its short name.",
			"  {\"kind\":\"verb\",\"id\":\"explain\"}",
		].join("\n"));
	});
});
