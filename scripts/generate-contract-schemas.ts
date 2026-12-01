import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { TOOL_CONTRACTS } from "../packages/spellkave-tool-contracts/src/metadata";
import { toolParameterSources, worldEventSources } from "./contract-schema-sources";

const root = fileURLToPath(new URL("../", import.meta.url));
const toolDirectory = "packages/spellkave-tool-contracts/schemas";
const eventDirectory = "packages/spellkave-world-events/schemas";
const page = "packages/spellkave-world-events/docs/contract-fields.md";
const dialect = "https://json-schema.org/draft/2020-12/schema";

interface Schema extends Record<string, unknown> {
	properties?: Record<string, Schema>;
	items?: Schema;
	prefixItems?: Schema[];
	anyOf?: Schema[];
	allOf?: Schema[];
	oneOf?: Schema[];
	patternProperties?: Record<string, Schema>;
	additionalProperties?: boolean | Schema;
}

function readUnion(sourceFile: string, name: string): Schema[] {
	const path = join(root, "packages/spellkave-world-events/src", sourceFile);
	const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
	const declarations = new Map(
		source.statements.flatMap((node) =>
			ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)
				? [[node.name.text, node] as const]
				: [],
		),
	);
	const union = declarations.get(name);
	if (!union || !ts.isTypeAliasDeclaration(union) || !ts.isUnionTypeNode(union.type)) {
		throw new Error(`Expected a union type named ${name} in ${sourceFile}`);
	}
	return union.type.types.map(convert);

	function object(members: ts.NodeArray<ts.TypeElement>): Schema {
		const properties: Record<string, Schema> = {};
		const required: string[] = [];
		for (const member of members) {
			if (!ts.isPropertySignature(member) || !member.type || !ts.isIdentifier(member.name)) {
				throw new Error(`Unsupported field in ${name}: ${member.getText(source)}`);
			}
			properties[member.name.text] = convert(member.type);
			if (!member.questionToken) required.push(member.name.text);
		}
		return { type: "object", properties, required, additionalProperties: false };
	}

	function convert(node: ts.TypeNode): Schema {
		if (ts.isTypeLiteralNode(node)) return object(node.members);
		if (ts.isArrayTypeNode(node)) return { type: "array", items: convert(node.elementType) };
		if (ts.isUnionTypeNode(node)) return { anyOf: node.types.map(convert) };
		if (ts.isLiteralTypeNode(node)) {
			if (ts.isStringLiteral(node.literal)) return { const: node.literal.text };
			if (node.literal.kind === ts.SyntaxKind.NullKeyword) return { type: "null" };
		}
		if (ts.isTypeReferenceNode(node)) {
			const reference = declarations.get(node.typeName.getText(source));
			if (
				reference &&
				ts.isInterfaceDeclaration(reference) &&
				!reference.heritageClauses &&
				!reference.typeParameters &&
				!node.typeArguments
			) {
				return object(reference.members);
			}
			if (node.getText(source) === "Readonly<Record<string, unknown>>") {
				return { type: "object", additionalProperties: true };
			}
		}
		switch (node.kind) {
			case ts.SyntaxKind.StringKeyword:
				return { type: "string" };
			case ts.SyntaxKind.NumberKeyword:
				return { type: "number" };
			case ts.SyntaxKind.BooleanKeyword:
				return { type: "boolean" };
			default:
				throw new Error(`Unsupported type in ${name}: ${node.getText(source)}`);
		}
	}
}

// Public schema descriptions retain the contract prose without internal work references.
function publicDescription(description: string): string {
	const bead = /sk-[a-z0-9]+(?:\.\d+)*/.source;
	return description
		.replace(new RegExp(` \\((?:bead )?${bead}\\)`, "g"), "")
		.replace(new RegExp(`[,;] (?:bead )?${bead}(?=[,)])`, "g"), "")
		.replace(new RegExp(` — bead ${bead}(?=\\))`, "g"), "")
		.replace(new RegExp(`(?:bead )?${bead}: `, "g"), "");
}

function annotate(schema: Schema, sources: Record<string, string>, label: string) {
	const pending = new Map(Object.entries(sources));
	const fields = new Map<string, string>();
	visit(schema, "", true);
	if (pending.size) {
		throw new Error(`Missing published fields in ${label}: ${[...pending.keys()].join(", ")}`);
	}
	return fields;

	function visit(node: Schema, path: string, field: boolean) {
		if (typeof node.description === "string") node.description = publicDescription(node.description);
		if (field) {
			const source = sources[path] ? `server:${sources[path]}` : "derived";
			node["x-source"] = source;
			pending.delete(path);
			if (path) fields.set(path, source);
		}
		for (const [key, property] of Object.entries(node.properties ?? {})) {
			visit(property, path ? `${path}.${key}` : key, true);
		}
		for (const [pattern, property] of Object.entries(node.patternProperties ?? {})) {
			visit(property, `${path}{${pattern}}`, true);
		}
		if (typeof node.additionalProperties === "object") {
			visit(node.additionalProperties, `${path}{*}`, true);
		}
		if (node.items) visit(node.items, `${path}[]`, true);
		node.prefixItems?.forEach((item, index) => visit(item, `${path}[${index}]`, true));
		for (const variant of [...node.anyOf ?? [], ...node.oneOf ?? [], ...node.allOf ?? []]) {
			visit(variant, path, false);
		}
	}
}

function generatedFiles() {
	const files = new Map<string, string>();
	const sections = [
		"# Contract field sources",
		"Generated by `pnpm contracts:generate` from the live tool parameter schemas, WorldEvent and ActPlayerResult declarations, and contract field source mappings.",
		"`server:` identifies a server column or reducer argument carried through by the SDK. `derived` identifies an SDK-owned envelope, projection or input. Brackets identify array items. The schemas describe the current encodings and optional fields.",
	];
	function emit(path: string, title: string, schema: Schema) {
		files.set(path, `${JSON.stringify({ $schema: dialect, title, ...schema }, null, "\t")}\n`);
	}
	function document(label: string, fields: Map<string, string>) {
		if (fields.size === 0) return;
		const rows = [...fields].map(([path, source]) => {
			const field = path.replaceAll("|", "\\|");
			return `| \`${field}\` | \`${source}\` |`;
		});
		sections.push(`### ${label}\n\n| Field | Source |\n| --- | --- |\n${rows.join("\n")}`);
	}
	for (const [source, title, file, sources] of [
		["world-events.ts", "WorldEvent", "world-event.json", worldEventSources],
		["act-result.ts", "ActPlayerResult", "act-player-result.json", {}],
	] as const) {
		sections.push(`## ${title}`);
		const variants = readUnion(source, title);
		const sourceMap: Record<string, Record<string, string>> = sources;
		const pending = new Set(Object.keys(sourceMap));
		for (const variant of variants) {
			const kind = variant.properties?.kind?.const;
			if (typeof kind !== "string") throw new Error(`Missing kind discriminator in ${title}`);
			document(kind, annotate(variant, sourceMap[kind] ?? {}, kind));
			pending.delete(kind);
		}
		if (pending.size) throw new Error(`Missing ${title} variants: ${[...pending].join(", ")}`);
		emit(`${eventDirectory}/${file}`, title, { "x-source": "derived", oneOf: variants });
	}
	sections.push("## Tool parameters");
	const pending = new Set(Object.keys(toolParameterSources));
	for (const { name, parameters } of TOOL_CONTRACTS) {
		const schema = JSON.parse(JSON.stringify(parameters)) as Schema;
		document(name, annotate(schema, toolParameterSources[name] ?? {}, name));
		pending.delete(name);
		emit(`${toolDirectory}/${name}.json`, name, schema);
	}
	if (pending.size) throw new Error(`Missing tools: ${[...pending].join(", ")}`);
	files.set(page, `${sections.join("\n\n")}\n`);
	return files;
}

const check = process.argv.includes("--check");
const files = generatedFiles();
const drift: string[] = [];
for (const [path, content] of files) {
	const target = join(root, path);
	if (check) {
		try {
			if (readFileSync(target, "utf8") === content) continue;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		}
		drift.push(path);
	} else {
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content);
	}
}
for (const directory of [toolDirectory, eventDirectory]) {
	for (const name of readdirSync(join(root, directory))) {
		if (!files.has(`${directory}/${name}`)) drift.push(`${directory}/${name} (obsolete)`);
	}
}
if (drift.length) {
	console.error(`Contract artifacts differ. Remove obsolete files and run pnpm contracts:generate.\n${drift.join("\n")}`);
	process.exitCode = 1;
}
