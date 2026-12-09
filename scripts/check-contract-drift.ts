import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { DECIMAL_ID_PATTERN } from "../packages/spellkave-world-model/src/index.ts";
import { readBindingsSnapshot } from "../packages/spellkave-world-client/scripts/generate-kernel-contract.ts";
import type { SchemaSnapshot } from "../packages/spellkave-world-client/src/core/world-contract/index.ts";
import { generatedFiles } from "./generate-contract-schemas.ts";

// Schema dictionaries include arbitrary JSON Schema keywords.
export type Schema = Record<string, any>;

export interface Field {
	path: string;
	name: string;
	source: string[];
	schema: Schema;
	optional: boolean;
}

export interface Difference {
	sdk: string;
	host: string;
	keyword: string;
	sdkValue: unknown;
	hostValue: unknown;
}

export interface Exception extends Omit<Difference, "host"> {
	host: string[];
	reason: string;
}

export interface Pair {
	sdk: string[];
	host: string;
	reason: string;
}

export interface Counts {
	compared: number;
	skippedDerived: number;
}

const hostDirectory = new URL("../packages/spellkave-tool-contracts/contracts/", import.meta.url);
const constraintKeywords = ["type", "pattern", "enum", "maxLength"];
const compositionKeywords = ["oneOf", "anyOf", "allOf"];

export function readJson<T = Schema>(url: URL): T {
	return JSON.parse(readFileSync(url, "utf8"));
}

function canonical(value: unknown): string {
	return JSON.stringify(value);
}

function referenceMember(value: Schema, key: string): Schema {
	const decoded = key.replaceAll("~1", "/").replaceAll("~0", "~");
	return value[decoded];
}

function dereference(node: Schema, root: Schema): Schema {
	if (!node.$ref) return node;
	if (!node.$ref.startsWith("#/")) {
		throw new Error(`Non-local schema reference: ${node.$ref}`);
	}

	const segments = node.$ref.slice(2).split("/");
	const target = segments.reduce(referenceMember, root);
	if (!target) throw new Error(`Missing reference: ${node.$ref}`);

	const siblings = Object.entries(node).filter(([key]) => key !== "$ref");
	return {
		...dereference(target, root),
		...Object.fromEntries(siblings),
	};
}

function constraintReferences(node: Schema, root: Schema): Schema {
	const resolved = dereference(node, root);
	const result = { ...resolved };
	for (const keyword of compositionKeywords) {
		if (!resolved[keyword]) continue;
		result[keyword] = resolved[keyword].map((variant: Schema) => {
			return constraintReferences(variant, root);
		});
	}
	return result;
}

export function fields(root: Schema, label: string): Field[] {
	const result: Field[] = [];

	function visit(
		raw: Schema,
		path: string,
		name: string,
		ancestors: Set<Schema>,
		optional = false,
	) {
		if (ancestors.has(raw)) throw new Error(`Recursive schema at ${path}`);
		const seen = new Set(ancestors).add(raw);
		const node = dereference(raw, root);
		const source = node["x-source"];
		if (source) {
			result.push({
				path,
				name,
				optional,
				source: (Array.isArray(source) ? [...source] : [source]).sort(),
				schema: constraintReferences(node, root),
			});
		}

		for (const [key, property] of Object.entries(node.properties ?? {})) {
			const propertyOptional = !(node.required ?? []).includes(key);
			visit(property as Schema, `${path}.${key}`, key, seen, propertyOptional);
		}
		if (node.items && typeof node.items === "object") {
			visit(node.items, `${path}[]`, `${name}[]`, seen);
		}
		for (const keyword of compositionKeywords) {
			const variants: Schema[] = node[keyword] ?? [];
			for (const [index, variant] of variants.entries()) {
				visit(variant, `${path}.${keyword}[${index}]`, "", seen);
			}
		}
		for (const [key, value] of Object.entries(node.patternProperties ?? {})) {
			visit(value as Schema, `${path}{${key}}`, `${name}{*}`, seen);
		}
		if (typeof node.additionalProperties === "object") {
			visit(node.additionalProperties, `${path}{*}`, `${name}{*}`, seen);
		}
	}

	visit(root, label, "", new Set());
	return result;
}

function memberType(members: readonly string[], name: string): string | undefined {
	const entry = members.find(member => member.split(":")[0]?.trim() === name);
	return entry?.slice(entry.indexOf(":") + 1).split(" = ")[0]?.trim();
}

/** Resolve every segment, including reducer argument product/Option members. */
export function resolvesSource(mark: string, snapshot: SchemaSnapshot): boolean {
	if (!mark.startsWith("server:")) return true;
	// The existing refusal-contract test validates the installed catalogue export.
	if (mark === "server:contract/refusal-codes.json") return true;

	const [owner, ...segments] = mark.slice(7).split(".");
	if (!owner || !segments.length) return false;
	let members: readonly string[] = snapshot.tables[owner]?.columns
		?? snapshot.views[owner]?.columns
		?? snapshot.reducers[owner]?.params
		?? [];

	for (let index = 0; index < segments.length; index++) {
		let type = memberType(members, segments[index]!);
		if (!type) return false;
		if (index === segments.length - 1) return true;
		while (type.startsWith("Option<") && type.endsWith(">")) {
			type = type.slice(7, -1);
		}
		const definition = snapshot.types[type] as { product?: string[] } | undefined;
		if (!definition?.product) return false;
		members = definition.product;
	}
	return false;
}

function literalType(value: unknown): string {
	return value === null ? "null" : typeof value;
}

function constraints(schema: Schema): Schema {
	const types = new Set<string>();
	const enums: unknown[] = [];
	let open = false;

	function collect(node: Schema) {
		if (node.type) {
			const declaredTypes = Array.isArray(node.type) ? node.type : [node.type];
			for (const type of declaredTypes) types.add(type);
		}
		if ("const" in node) {
			enums.push(node.const);
			types.add(literalType(node.const));
		} else if (node.enum) {
			enums.push(...node.enum);
			for (const value of node.enum) types.add(literalType(value));
		} else if (node.type && node.type !== "null") {
			open = true;
		}
		const variants = [...node.anyOf ?? [], ...node.oneOf ?? []];
		for (const variant of variants) collect(variant);
	}

	collect(schema);
	return {
		type: [...types].sort(),
		pattern: schema.pattern,
		enum: !open && enums.length ? [...new Set(enums)].sort() : undefined,
		maxLength: schema.maxLength,
	};
}

function normalizeHostNull(sdk: Field, left: Schema, right: Schema) {
	// Optional SDK absence matches host null only for an otherwise identical type set.
	if (!sdk.optional || left.type.includes("null") || !right.type.includes("null")) return;
	const nonNullTypes = right.type.filter((type: string) => type !== "null");
	if (canonical(nonNullTypes) === canonical(left.type)) right.type = left.type;
}

function sameSourceFields(sdk: Field, host: Field): boolean {
	// Equal names compare automatically only when their server-source identity agrees.
	return Boolean(sdk.name)
		&& sdk.name === host.name
		&& canonical(sdk.source) === canonical(host.source);
}

function listedDerivedMatch(sdk: Field, host: Field, pairs: Pair[]): boolean {
	return pairs.some(pair => pair.sdk.includes(sdk.path) && pair.host === host.path);
}

function derivedPairFields(pair: Pair, sdk: Field[], host: Field[]): [Field, Field] {
	// Derived ownership alone is not identity; reasoned pairs select the shared vocabulary.
	const left = pair.sdk.map(path => sdk.find(field => field.path === path));
	const right = host.find(field => field.path === pair.host);
	const invalidLeft = left.some(field => !field || canonical(field.source) !== '["derived"]');
	if (!left.length || invalidLeft || !right
		|| canonical(right.source) !== '["derived"]' || !pair.reason.trim()) {
		throw new Error(`Stale or unreasoned derived pair: ${JSON.stringify(pair)}`);
	}

	const first = left[0]!;
	const schema = left.length === 1
		? first.schema
		: { anyOf: left.map(field => field!.schema) };
	return [{
		...first,
		schema,
		optional: left.every(field => field!.optional),
	}, right];
}

export function compareFields(
	sdk: Field[],
	host: Field[],
	pairs: Pair[] = [],
	counts: Counts = { compared: 0, skippedDerived: 0 },
): Difference[] {
	const differences: Difference[] = [];

	function compare(leftField: Field, rightField: Field) {
		counts.compared++;
		const left = constraints(leftField.schema);
		const right = constraints(rightField.schema);
		normalizeHostNull(leftField, left, right);
		for (const keyword of constraintKeywords) {
			if (canonical(left[keyword]) === canonical(right[keyword])) continue;
			differences.push({
				sdk: leftField.path,
				host: rightField.path,
				keyword,
				sdkValue: left[keyword] ?? null,
				hostValue: right[keyword] ?? null,
			});
		}
	}

	for (const sdkField of sdk) {
		for (const hostField of host) {
			if (!sameSourceFields(sdkField, hostField)) continue;
			if (sdkField.source.some(source => source.startsWith("server:"))) {
				compare(sdkField, hostField);
			} else if (!listedDerivedMatch(sdkField, hostField, pairs)) {
				counts.skippedDerived++;
			}
		}
	}
	for (const pair of pairs) {
		const [left, right] = derivedPairFields(pair, sdk, host);
		compare(left, right);
	}
	return differences;
}

interface ExpectedDifference {
	difference: Difference;
	reason: string;
}

function expandExceptions(exceptions: Exception[]): ExpectedDifference[] {
	const expected: ExpectedDifference[] = [];
	for (const exception of exceptions) {
		for (const host of exception.host) {
			expected.push({
				difference: {
					sdk: exception.sdk,
					host,
					keyword: exception.keyword,
					sdkValue: exception.sdkValue,
					hostValue: exception.hostValue,
				},
				reason: exception.reason,
			});
		}
	}
	return expected;
}

function differenceKey(difference: Difference): string {
	return canonical([
		difference.sdk,
		difference.host,
		difference.keyword,
		difference.sdkValue,
		difference.hostValue,
	]);
}

function matchingException(difference: Difference, expected: ExpectedDifference[]): number {
	return expected.findIndex(entry => differenceKey(entry.difference) === differenceKey(difference));
}

export function exceptionFailures(differences: Difference[], exceptions: Exception[]): string[] {
	const errors: string[] = [];
	for (const exception of exceptions) {
		if (!exception.host.length) {
			errors.push(`Stale exception with no host fields: ${exception.sdk}`);
		}
	}

	const expected = expandExceptions(exceptions);
	const used = new Set<number>();
	for (const difference of differences) {
		const index = matchingException(difference, expected);
		if (index < 0) {
			errors.push(`Unapproved drift: ${JSON.stringify(difference)}`);
		} else {
			used.add(index);
			if (!expected[index]!.reason.trim()) {
				errors.push(`Missing exception reason: ${index}`);
			}
		}
	}
	for (const [index, entry] of expected.entries()) {
		if (!used.has(index)) errors.push(`Stale exception: ${JSON.stringify(entry)}`);
		if (matchingException(entry.difference, expected) !== index) {
			errors.push(`Duplicate exception: ${index}`);
		}
	}
	return errors;
}

export function verifyHostPin(bytes: Buffer, pin: Schema): string[] {
	const errors: string[] = [];
	if (!/^[0-9a-f]{40}$/.test(pin.commit)
		|| pin.repository !== "https://github.com/b4mad-technologies/sk-npc-host"
		|| pin.path !== "crates/spellkave-npc-host/contract/brain-v2.schema.json") {
		errors.push("Invalid host schema provenance");
	}
	if (createHash("sha256").update(bytes).digest("hex") !== pin.sha256) {
		errors.push("Host schema checksum differs from pin");
	}
	return errors;
}

function sdkFields(): Field[] {
	const result: Field[] = [];
	for (const [file, text] of generatedFiles()) {
		if (!file.endsWith(".json")) continue;
		result.push(...fields(JSON.parse(text), file.split("/").at(-1)!));
	}
	return result;
}

function sourceFailures(sdk: Field[], snapshot: SchemaSnapshot): string[] {
	const errors: string[] = [];
	for (const field of sdk) {
		for (const source of field.source) {
			if (!resolvesSource(source, snapshot)) {
				errors.push(`Unresolved ${source} at ${field.path}`);
			}
		}
	}
	return errors;
}

function decimalPatternFailures(allFields: Field[]): string[] {
	const errors: string[] = [];
	// Every decimal pattern compared here must use the shared lexical contract.
	for (const field of allFields) {
		if (field.schema.pattern?.includes("[0-9]") && field.schema.pattern !== DECIMAL_ID_PATTERN) {
			errors.push(`Noncanonical decimal pattern at ${field.path}: ${field.schema.pattern}`);
		}
	}
	return errors;
}

export function checkContractDrift(counts: Counts = { compared: 0, skippedDerived: 0 }): string[] {
	const errors: string[] = [];
	const bytes = readFileSync(new URL("brain-v2.schema.json", hostDirectory));
	const pin = readJson(new URL("brain-v2.pin.json", hostDirectory));
	errors.push(...verifyHostPin(bytes, pin));

	const host = fields(JSON.parse(bytes.toString()), "host");
	const sdk = sdkFields();
	const snapshot = readBindingsSnapshot();
	errors.push(...sourceFailures(sdk, snapshot));
	errors.push(...decimalPatternFailures([...sdk, ...host]));

	const pairs = readJson<Pair[]>(new URL("./contract-drift-pairs.json", import.meta.url));
	const differences = compareFields(sdk, host, pairs, counts);
	if (!counts.compared) errors.push("No shared contract pairs compared");
	const exceptions = readJson<Exception[]>(new URL("./contract-drift-exceptions.json", import.meta.url));
	errors.push(...exceptionFailures(differences, exceptions));
	return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const counts = { compared: 0, skippedDerived: 0 };
	const errors = checkContractDrift(counts);
	console.log(`Contract pairs compared=${counts.compared}, skipped as derived=${counts.skippedDerived}`);
	for (const error of errors) console.error(error);
	if (errors.length) {
		process.exitCode = 1;
	} else {
		console.log("Server source marks and pinned host contract agree (with current reasoned exceptions).");
	}
}
