/**
 * Check names against the installed @spellkave/bindings world.schema.json via
 * the existing kernel-contract snapshot loader. Run with `pnpm schema:check`;
 * docs:check and CI run it too. No server, emitted JS or TS type checker.
 *
 * Scan reader/subscription catalogs, reader RequiredTables declarations,
 * subscription SQL/builders, reducer/procedure ports, string snapshot lookups,
 * author-target lookup maps and fixture constructors. Follow static constants,
 * arrays, spreads, named imports and workspace re-exports. Generic runtime inputs (e.g.
 * subscribeLiveQueries(connection, queries)) remain runtime/shape-check concerns;
 * HTTP publisher SQL is deliberately outside the subscription surface.
 */
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { readBindingsSnapshot } from "../packages/spellkave-world-client/scripts/generate-kernel-contract.ts";
import type { SchemaSnapshot } from "../packages/spellkave-world-client/src/core/world-contract/index.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
export const EXPECTED_CATALOG_CONSTANTS = [
	"CONNECTION_BASELINE",
	"READER_SCOPED_TABLES",
	"REPLAY_PANEL_TABLES",
	"OPTIONAL_SATELLITE_TABLES",
	"SNAPSHOT_TABLE_NAMES",
	"STRICT_REDUCERS",
] as const;
export interface ScanResult {
	findings: Finding[];
	catalogsFound: string[];
	counts: {
		catalogConstants: number;
		tableNames: number;
		reducerNames: number;
		procedureNames: number;
		subscriptionQueries: number;
		fixtureConstructors: number;
	};
}

export function coverageFailures(result: ScanResult): string[] {
	return [
		...EXPECTED_CATALOG_CONSTANTS
			.filter(name => !result.catalogsFound.includes(name))
			.map(name => `expected catalog constant not found: ${name}`),
		...Object.entries(result.counts)
			.filter(([, count]) => count === 0)
			.map(([group]) => `no checks recorded for group: ${group}`),
	];
}

type Surface = "table" | "reducer" | "procedure";
export interface Finding { file: string; line: number; surface: Surface; name: string; }
const camel = (name: string) => name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const unwrap = (node: ts.Expression): ts.Expression =>
	ts.isAsExpression(node) || ts.isSatisfiesExpression(node) ||
		ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)
		? unwrap(node.expression) : node;
const key = (node: ts.Node | undefined): string | undefined => node &&
	(ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined;

/** These are optional legacy authoring probes, never subscriptions. The published
 * bindings omit the private definition; the reader explicitly tolerates absence. */
const optionalLookups = new Map([
	[
		"packages/spellkave-session/src/authoring/live-author-target.ts:containment_policy_definition",
		"optional legacy vocabulary probe",
	],
]);

export function checkSources(texts: ReadonlyMap<string, string>, schema: SchemaSnapshot): Finding[] {
	return scanSources(texts, schema).findings;
}

export function scanSources(texts: ReadonlyMap<string, string>, schema: SchemaSnapshot): ScanResult {
	const catalogsFound = new Set<string>();
	const expectedCatalogs = new Set<string>(EXPECTED_CATALOG_CONSTANTS);
	const counts: ScanResult["counts"] = {
		catalogConstants: 0,
		tableNames: 0,
		reducerNames: 0,
		procedureNames: 0,
		subscriptionQueries: 0,
		fixtureConstructors: 0,
	};
	const checked = new Set<string>();
	function count(node: ts.Node, group: keyof ScanResult["counts"], name = "") {
		const id = `${node.getSourceFile().fileName}:${node.pos}:${group}:${name}`;
		if (checked.has(id)) return;
		checked.add(id);
		counts[group]++;
	}
	const surfaces = {
		table: new Set([...Object.entries(schema.tables).filter(([, t]) => t.access === "public").map(([n]) => n),
		...Object.entries(schema.views).filter(([, v]) => v.public).map(([n]) => n)]),
		reducer: new Set(Object.keys(schema.reducers)),
		procedure: new Set(Object.keys(schema.procedures)),
	};
	for (const set of Object.values(surfaces)) for (const name of [...set]) set.add(camel(name));
	const sources = new Map([...texts].map(([file, text]) => [file,
		ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)]));
	const moduleCache = ts.createModuleResolutionCache(root, path => path);
	function importedSource(specifier: string, from: ts.SourceFile): ts.SourceFile | undefined {
		if (specifier.startsWith(".")) {
			const path = resolve(root, dirname(from.fileName), specifier);
			for (const candidate of [path, `${path}.ts`, join(path, "index.ts")]) {
				const source = sources.get(relative(root, candidate));
				if (source) return source;
			}
		} else if (specifier.startsWith("@spellkave/")) {
			// Use package exports and workspace links without constructing a program.
			const resolved = ts.resolveModuleName(specifier, resolve(root, from.fileName), {
				moduleResolution: ts.ModuleResolutionKind.Bundler,
				module: ts.ModuleKind.ESNext,
			}, ts.sys, moduleCache).resolvedModule;
			if (resolved) return sources.get(relative(root, resolved.resolvedFileName));
		}
	}
	function exportedValue(source: ts.SourceFile, name: string, seen = new Set<string>()): ts.Expression | undefined {
		const id = `${source.fileName}:${name}`;
		if (seen.has(id)) return;
		seen.add(id);
		for (const statement of source.statements) {
			if (ts.isVariableStatement(statement)) {
				const value = statement.declarationList.declarations.find(d => key(d.name) === name)?.initializer;
				if (value) return value;
			}
			if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier ||
				!ts.isStringLiteral(statement.moduleSpecifier)) continue;
			const imported = importedSource(statement.moduleSpecifier.text, source);
			if (!imported) continue;
			if (!statement.exportClause) {
				const value = exportedValue(imported, name, seen);
				if (value) return value;
			} else if (ts.isNamedExports(statement.exportClause)) {
				const exported = statement.exportClause.elements.find(e => e.name.text === name);
				if (exported) return exportedValue(imported, (exported.propertyName ?? exported.name).text, seen);
			}
		}
	}
	const definitions = new Map<ts.Node, Map<string, ts.Expression>>();
	function scope(node: ts.Node): ts.Node {
		for (let parent = node.parent; parent; parent = parent.parent)
			if (ts.isBlock(parent) || ts.isFunctionLike(parent) || ts.isSourceFile(parent)) return parent;
		return node.getSourceFile();
	}
	function define(node: ts.Node, name: string, value: ts.Expression) {
		const owner = scope(node);
		const defs = definitions.get(owner) ?? new Map<string, ts.Expression>();
		defs.set(name, value);
		definitions.set(owner, defs);
	}
	function definition(node: ts.Identifier): ts.Expression | undefined {
		for (let parent: ts.Node | undefined = node; parent; parent = parent.parent) {
			const value = definitions.get(parent)?.get(node.text);
			if (value) return value;
			// A callback parameter shadows any outer catalog with the same name.
			if (ts.isFunctionLike(parent) && parent.parameters.some(p => key(p.name) === node.text)) return;
		}
	}
	for (const source of sources.values()) {
		function visit(node: ts.Node) {
			if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
				define(node, node.name.text, node.initializer);
			if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
				const imported = importedSource(node.moduleSpecifier.text, source);
				const bindings = node.importClause?.namedBindings;
				if (imported && bindings && ts.isNamedImports(bindings)) for (const binding of bindings.elements) {
					const value = exportedValue(imported, (binding.propertyName ?? binding.name).text);
					if (value) define(node, binding.name.text, value);
				}
			}
			ts.forEachChild(node, visit);
		}
		visit(source);
	}
	const findings = new Map<string, Finding>();
	function report(node: ts.Node, surface: Surface, name: string, optional = false) {
		const source = node.getSourceFile();
		const groups = { table: "tableNames", reducer: "reducerNames", procedure: "procedureNames" } as const;
		count(node, groups[surface], name);
		if (surfaces[surface].has(name) && !(surface === "table" && /^raw[_A-Z]/.test(name))) return;
		// Only available in server builds with the test-rng-seed feature; tick.ts
		// checks for the function before calling. Never exempt subscriptions.
		if (surface === "reducer" && name === "debugSetRngSeed" &&
			source.fileName === "packages/spellkave-world-client/src/core/reducers/tick.ts") return;
		if (optional && optionalLookups.has(`${source.fileName}:${name}`)) return;
		const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
		const finding = { file: source.fileName, line, surface, name };
		findings.set(`${source.fileName}:${line}:${surface}:${name}`, finding);
	}
	function dereference(node: ts.Expression, seen: Set<ts.Node>): ts.Expression {
		node = unwrap(node);
		if (ts.isIdentifier(node) && !seen.has(node)) {
			seen.add(node);
			const value = definition(node);
			if (value) return dereference(value, seen);
		}
		return node;
	}
	function names(node: ts.Expression, surface: Surface, optional = false, seen = new Set<ts.Node>()) {
		node = dereference(node, seen);
		if (seen.has(node)) return;
		seen.add(node);
		if (ts.isStringLiteralLike(node)) report(node, surface, node.text, optional);
		else if (ts.isArrayLiteralExpression(node)) for (const item of node.elements)
			names(ts.isSpreadElement(item) ? item.expression : item, surface, optional, new Set(seen));
		else if (ts.isObjectLiteralExpression(node)) {
			for (const property of node.properties) {
				if (ts.isPropertyAssignment(property)) names(property.initializer, surface, optional, new Set(seen));
				else if (ts.isSpreadAssignment(property)) names(property.expression, surface, optional, new Set(seen));
			}
		} else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
			["values", "from"].includes(node.expression.name.text) && node.arguments[0])
			names(node.arguments[0], surface, optional, seen);

	}
	function member(node: ts.Expression): { base: ts.Expression; name?: string; location: ts.Node; } | undefined {
		node = unwrap(node);
		if (ts.isPropertyAccessExpression(node)) {
			return { base: unwrap(node.expression), name: node.name.text, location: node.name };
		}
		if (ts.isElementAccessExpression(node)) {
			return {
				base: unwrap(node.expression),
				name: ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined,
				location: node,
			};
		}
	}
	function port(node: ts.Expression): Surface | undefined {
		node = dereference(node, new Set());
		const name = member(node)?.name;
		if ((name === "reducers" || name === "procedures" || name === "controlReducers") &&
			/(?:conn|connection|context|session)$/.test(member(node)!.base.getText()))
			return name === "procedures" ? "procedure" : "reducer";
		if (ts.isIdentifier(node) && /^(?:reducers|procedures|controlReducers)$/.test(node.text))
			return node.text === "procedures" ? "procedure" : "reducer";
		if (ts.isCallExpression(node) && key(node.expression) === "liveReducerPorts") return "reducer";
	}
	function query(node: ts.Node, seen = new Set<ts.Node>()) {
		if (seen.has(node)) return;
		seen.add(node);
		if (ts.isIdentifier(node)) {
			const init = definition(node);
			if (init) query(init, seen);
		}
		if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
			const sql = ts.isTemplateExpression(node)
				? node.head.text + node.templateSpans.map(s => `?${s.literal.text}`).join("")
				: node.text;
			if (ts.isTemplateExpression(node) && /\b(?:FROM|JOIN)\s+$/.test(node.head.text)) {
				const firstSpan = node.templateSpans[0];
				if (!firstSpan) throw new Error("template expression has no span");
				names(firstSpan.expression, "table");
			}
			if (/\bFROM\b/i.test(sql)) count(node, "subscriptionQueries");
			for (const match of sql.matchAll(/\b(?:FROM|JOIN)\s+["`]?([a-zA-Z_]\w*)/gi)) {
				const table = match[1];
				if (table === undefined) throw new Error("missing SQL table capture");
				report(node, "table", table);
			}
		}
		if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
			node.expression.name.text === "map") {
			// Query factories map a catalog to SELECT * FROM ${table}.
			const callback = node.arguments[0] && dereference(node.arguments[0], new Set());
			if (callback && /\bFROM\s+\$\{/.test(callback.getText())) names(node.expression.expression, "table");
		}
		if (ts.isPropertyAccessExpression(node) && key(unwrap(node.expression)) === "tables") {
			for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
				if (ts.isArrowFunction(parent) && parent.parameters.some(p => key(p.name) === "tables")) {
					count(node, "subscriptionQueries");
					report(node.name, "table", node.name.text);
					break;
				}
			}
		}
		ts.forEachChild(node, child => query(child, seen));
	}
	for (const source of sources.values()) {
		const fixture = /(?:__tests__|\/test\/|\.test\.|\.spec\.)/.test(source.fileName);
		function visit(node: ts.Node) {
			if (!fixture) {
				if (ts.isVariableDeclaration(node) && node.initializer) {
					const name = key(node.name) ?? "";
					const catalog = expectedCatalogs.has(name);
					if (catalog) {
						catalogsFound.add(name);
						count(node, "catalogConstants");
					}
					if (catalog || node.type?.getText(source).includes("RequiredTables") || name === "requiredTables")
						names(node.initializer, name === "STRICT_REDUCERS" ? "reducer" : "table");
				}
				if (ts.isPropertyAssignment(node) && key(node.name) === "requiredTables") names(node.initializer, "table");
				// Author-target's data-driven lookup map supplies liveTableRows(accessor.table).
				if (ts.isPropertyAssignment(node) && key(node.name) === "table" &&
					source.fileName.endsWith("/live-author-target.ts")) names(node.initializer, "table", true);
				if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
					const access = member(node)!;
					const surface = port(access.base);
					if (surface && access.name) report(access.location, surface, access.name);
				}
				if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) &&
					ts.isVariableDeclaration(node.parent.parent) && node.parent.parent.initializer) {
					const surface = port(node.parent.parent.initializer);
					const name = key(node.propertyName ?? node.name);
					if (surface && name) report(node, surface, name);
				}
				if (ts.isCallExpression(node)) {
					const name = key(node.expression) ?? member(node.expression)?.name;
					if (name === "invokeLiveReducer" && node.arguments[1]) names(node.arguments[1], "reducer");
					if (name === "firstPopulatedHandle" || name === "tableRows" || name === "liveTableRows" ||
						name === "liveTableRowsOptional" || name === "readLiveRows" || name === "readScopedTableRows" ||
						(name === "rows" && key(node.arguments[0]) === "db")) {
						const args = name === "liveTableRows" || name === "liveTableRowsOptional" ||
							name === "readLiveRows" || name === "readScopedTableRows"
							? node.arguments.slice(1, 2) : node.arguments.slice(1);
						for (const arg of args) names(arg, "table", name === "liveTableRowsOptional");
					}
					if (name === "subscribe" || name === "subscribeLiveQueries") for (const arg of node.arguments) query(arg);
				}
			}
			// Fixture constructors take a map of table names, not manifest row kinds.
			if (ts.isCallExpression(node) && /^(?:makeDb|snapshotDbFromFixture|snapshotDbFromRows)$/.test(key(node.expression) ?? "")) {
				const arg = node.arguments[0] && dereference(node.arguments[0], new Set());
				if (arg && ts.isObjectLiteralExpression(arg)) {
					count(node, "fixtureConstructors");
					for (const p of arg.properties) {
						if (!ts.isPropertyAssignment(p)) continue;
						const name = key(p.name);
						// The helper's ordering test deliberately uses these two toy handles.
						if (source.fileName === "packages/spellkave-world-client/src/__tests__/snapshot-rows.test.ts" &&
							(name === "first" || name === "second")) continue;
						if (name) report(p.name, "table", name);
					}
				}
			}
			ts.forEachChild(node, visit);
		}
		visit(source);
	}
	return {
		findings: [...findings.values()].sort((a, b) =>
			a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name)),
		catalogsFound: [...catalogsFound],
		counts,
	};
}

export function checkWorkspace(): ScanResult {
	const files = ts.sys.readDirectory(
		join(root, "packages"), [".ts", ".tsx"],
		["**/node_modules/**", "**/dist/**", "**/*.generated.ts"], ["*/src/**/*"],
	);
	return scanSources(
		new Map(files.map(file => [relative(root, file), readFileSync(file, "utf8")])),
		readBindingsSnapshot(),
	);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const result = checkWorkspace();
	const coverageErrors = coverageFailures(result);
	for (const f of result.findings)
		console.error(`${f.file}:${f.line}: unknown public ${f.surface} ${f.name}`);
	for (const error of coverageErrors) console.error(error);
	if (result.findings.length || coverageErrors.length) process.exitCode = 1;
	else console.log("Published schema names passed: " + Object.entries(result.counts)
		.map(([group, count]) => `${group}=${count}`).join(", "));
}
