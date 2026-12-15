import { fromJsonSchema, type JsonSchemaType } from "@modelcontextprotocol/server";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/server/validators/ajv";

// Schema positions only: examples, defaults and property names are data, even
// when they contain keys named `items`.
const maps = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas", "dependencies"]);
const singles = new Set(["items", "additionalItems", "additionalProperties", "unevaluatedItems", "unevaluatedProperties", "contains", "propertyNames", "not", "if", "then", "else", "contentSchema"]);
const lists = new Set(["allOf", "anyOf", "oneOf", "prefixItems"]);
const pointer = (part: string) => part.replaceAll("~", "~0").replaceAll("/", "~1");
const modern = (dialect: unknown) => dialect === undefined || (typeof dialect === "string" && /^https?:\/\/json-schema.org\/draft\/2020-12\/schema#?$/.test(dialect));

type Scope = { moves: Map<string, string>; path: string };
function validationSchema(schema: JsonSchemaType): JsonSchemaType {
	// Let the SDK select the declared dialect. Draft-07/2019-09 already
	// understand array-valued items; never switch the entire schema to draft-07.
	if (!modern(schema.$schema)) return schema;
	const root: Scope = { moves: new Map(), path: "#" };
	const references: { node: Record<string, unknown>; scope: Scope }[] = [];
	const resources = new Map<string, Scope>();
	function visit(value: unknown, scopes: Scope[]): unknown {
		if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
		const node = value as Record<string, unknown>;
		if (!modern(node.$schema)) return value;
		if (typeof node.$id === "string") {
			const resource: Scope = { moves: new Map(), path: "#" };
			resources.set(node.$id, resource);
			scopes = [...scopes, resource];
		}
		const scope = scopes.at(-1)!;
		const childScopes = (key: string) => scopes.map(entry => ({ ...entry, path: `${entry.path}/${pointer(key)}` }));
		const tuple = Array.isArray(node.items);
		if (tuple && node.prefixItems !== undefined) throw new Error("Tuple schema cannot combine array-valued items and prefixItems.");
		let changed = tuple;
		const result: Record<string, unknown> = {};
		for (const [key, child] of Object.entries(node)) {
			let next = child;
			if (maps.has(key) && child && typeof child === "object" && !Array.isArray(child)) {
				next = Object.fromEntries(Object.entries(child).map(([name, entry]) => [name, visit(entry, childScopes(key).map(scope => ({ ...scope, path: `${scope.path}/${pointer(name)}` })))]));
				if (Object.entries(child).every(([name, entry]) => (next as Record<string, unknown>)[name] === entry)) next = child;
			} else if ((lists.has(key) || (key === "items" && tuple)) && Array.isArray(child)) {
				next = child.map((entry, index) => visit(entry, childScopes(key).map(scope => ({ ...scope, path: `${scope.path}/${index}` }))));
				if (child.every((entry, index) => (next as unknown[])[index] === entry)) next = child;
			} else if (singles.has(key)) next = visit(child, childScopes(key));
			changed ||= next !== child;
			result[key] = next;
		}
		if (tuple) {
			result.prefixItems = result.items;
			result.items = result.additionalItems ?? true;
			delete result.additionalItems;
			for (const entry of scopes) {
				entry.moves.set(`${entry.path}/items`, "prefixItems");
				entry.moves.set(`${entry.path}/additionalItems`, "items");
			}
		}
		// These copies can be rewritten later, after every target is known.
		if (typeof node.$ref === "string" || typeof node.$dynamicRef === "string") {
			references.push({ node: result, scope });
			changed = true;
		}
		return changed ? result : value;
	}
	const normalized = visit(schema, [root]) as JsonSchemaType;
	if (root.moves.size === 0) return schema;
	for (const { node, scope } of references) {
		for (const key of ["$ref", "$dynamicRef"]) {
			if (typeof node[key] !== "string") continue;
			const ref = node[key];
			const hash = ref.indexOf("#");
			if (hash < 0) continue;
			const resource = ref.slice(0, hash);
			const target = resource === "" ? scope : resources.get(resource);
			if (!target) continue;
			const fragment = ref.slice(hash);
			const parts = fragment.split("/");
			// Match against original paths so nested tuple moves compose.
			for (const [path, replacement] of target.moves) {
				if (fragment === path || fragment.startsWith(`${path}/`)) parts[path.split("/").length - 1] = replacement;
			}
			node[key] = resource + parts.join("/");
		}
	}
	return normalized;
}

const validator = new AjvJsonSchemaValidator();
/** Keep the SDK's default provider unless a private tuple projection is needed. */
export function tupleInputSchema(schema: JsonSchemaType) {
	const normalized = validationSchema(schema);
	return normalized === schema
		? fromJsonSchema(schema)
		: fromJsonSchema(schema, { getValidator: () => validator.getValidator(normalized) });
}
