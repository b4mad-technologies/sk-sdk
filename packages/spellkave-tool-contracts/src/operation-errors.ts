import type { TSchema } from "typebox";
import { Errors } from "typebox/value";

/**
 * Runtime argument-validation finding with its schema path and diagnostic message.
 */
export interface ToolArgumentIssue {
	path: string;
	message: string;
}

type SchemaNode = Record<string, unknown>;
const isNode = (value: unknown): value is SchemaNode => typeof value === "object" && value !== null && !Array.isArray(value);

/** The property every arm of a union declares with a constant value, such as `primitive`. */
function discriminator(arms: readonly unknown[]): string | undefined {
	const first = isNode(arms[0]) && isNode(arms[0].properties) ? arms[0].properties : undefined;
	return Object.keys(first ?? {}).find((key) =>
		arms.every((arm) => isNode(arm) && isNode(arm.properties) && isNode(arm.properties[key]) && arm.properties[key].const !== undefined));
}

const encodePointer = (segment: string) => segment.replace(/~/g, "~0").replace(/\//g, "~1");

/**
 * `schema` with every discriminated union (`anyOf` arms told apart by one constant
 * property) replaced by the arm `value` names, so findings come from that arm alone and
 * the per-call error cap is not spent on the others. A value that names no arm gets one
 * finding in `unnamed` instead. Array items are narrowed only when every element names
 * the same arm.
 */
function narrowUnions(node: unknown, value: unknown, path: string, unnamed: ToolArgumentIssue[]): unknown {
	if (!isNode(node)) return node;
	const arms = node.anyOf;
	if (Array.isArray(arms)) {
		const key = discriminator(arms);
		if (key === undefined || !isNode(value)) return node;
		const constOf = (arm: unknown) => ((arm as SchemaNode).properties as Record<string, SchemaNode>)[key]?.const;
		const arm = arms.find((candidate) => constOf(candidate) === value[key]);
		if (arm !== undefined) return narrowUnions(arm, value, path, unnamed);
		unnamed.push({ path: `${path}/${encodePointer(key)}`, message: `must be one of ${arms.map((candidate) => JSON.stringify(constOf(candidate))).join(", ")}` });
		return {};
	}
	let narrowed: SchemaNode = node;
	if (isNode(node.properties) && isNode(value)) {
		narrowed = {
			...narrowed,
			properties: Object.fromEntries(Object.entries(node.properties).map(([key, field]) =>
				[key, key in value ? narrowUnions(field, value[key], `${path}/${encodePointer(key)}`, unnamed) : field])),
		};
	}
	if (isNode(node.items) && Array.isArray(value) && value.length > 0) {
		const items = value.map((element, index) => narrowUnions(node.items, element, `${path}/${index}`, unnamed));
		const first = JSON.stringify(items[0]);
		if (items.every((item) => JSON.stringify(item) === first)) narrowed = { ...narrowed, items: items[0] };
	}
	return narrowed;
}

/**
 * Argument-validation findings for `value` against `schema`, in TypeBox order. A refused
 * unknown key gets its own finding whose path names the key, so a caller sees which field
 * to drop instead of only the object that holds it. Inside a discriminated union only the
 * arm the value names is reported, or one finding when it names none.
 */
export function toolArgumentIssues(schema: TSchema, value: unknown): ToolArgumentIssue[] {
	const unnamed: ToolArgumentIssue[] = [];
	const narrowed = narrowUnions(schema, value, "", unnamed) as TSchema;
	return [...unnamed, ...[...Errors(narrowed, value)].flatMap((issue) => {
		const extra = issue.keyword === "additionalProperties"
			? (issue.params as { additionalProperties?: unknown }).additionalProperties
			: undefined;
		if (!Array.isArray(extra) || extra.length === 0) return [{ path: issue.instancePath, message: issue.message }];
		return extra.map((key) => ({ path: `${issue.instancePath}/${encodePointer(String(key))}`, message: "is not a parameter of this tool" }));
	})];
}

/** Raised before an execution body receives invalid TypeBox arguments. */
export class ToolArgumentValidationError extends Error {
	readonly toolName: string;
	readonly issues: readonly ToolArgumentIssue[];

	constructor(toolName: string, issues: readonly ToolArgumentIssue[]) {
		super(`Invalid arguments for '${toolName}'.`);
		this.name = "ToolArgumentValidationError";
		this.toolName = toolName;
		this.issues = issues;
	}
}

/** Infrastructure/configuration failures are thrown, never world rejections. */
export class OperationError extends Error {
	override readonly name = "OperationError";
	readonly reason: "configuration" | "connection" | "filesystem" | "process" | "aborted";
	constructor(reason: OperationError["reason"], message: string, options?: ErrorOptions) {
		super(message, options);
		this.reason = reason;
	}
}
