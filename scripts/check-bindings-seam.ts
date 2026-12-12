import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { programSdkViolations } from "./mcp-connect-seam";
import assert from "node:assert/strict";

const packagesDir = fileURLToPath(new URL("../packages/", import.meta.url));
const bindings = "@spellkave/bindings";
const manifests = readdirSync(packagesDir, { withFileTypes: true })
	.filter(
		(entry) =>
			entry.isDirectory() && ts.sys.fileExists(join(packagesDir, entry.name, "package.json")),
	)
	.map((entry) => join(packagesDir, entry.name));
const sdk = join(packagesDir, "spellkave-world-client");
const authorTools = join(packagesDir, "spellkave-author-tools");
/**
 * The author-tools modules that may read the bindings package, and what each
 * may read: data files only, never generated code. `bindings-data.ts` imports
 * the two JSON files in any host; the Node-only `node/bindings-docs.ts` reads
 * files under `docs/` and finds the package root through `world.docs.json`.
 * `docs-corpus.ts` only RETURNS a `docs/*` specifier as data, naming where a
 * server page is installed; it never imports or reads it.
 */
export const BINDINGS_DATA_READER = join(authorTools, "src/bindings-data.ts");
export const BINDINGS_DOCS_READER = join(authorTools, "src/node/bindings-docs.ts");
export const BINDINGS_DOCS_NAMER = join(authorTools, "src/docs-corpus.ts");

export function namesBindings(specifier: string): boolean {
	return /(?:^|\/)@spellkave\/bindings(?:\/|$)/.test(specifier);
}

const WORLD_DOCS = (specifier: string) => specifier === "@spellkave/bindings/world.docs.json";
const WORLD_SCHEMA = (specifier: string) => specifier === "@spellkave/bindings/world.schema.json";
const DOCS_PREFIX = "@spellkave/bindings/docs/";
const DOCS_FILE = (specifier: string) =>
	specifier.startsWith(DOCS_PREFIX) &&
	specifier
		.slice(DOCS_PREFIX.length)
		.split("/")
		.every((part) => part !== "" && part !== "." && part !== "..");
const BINDINGS_DATA_ALLOWED = new Map<string, readonly ((specifier: string) => boolean)[]>([
	[BINDINGS_DATA_READER, [WORLD_DOCS, WORLD_SCHEMA]],
	[BINDINGS_DOCS_READER, [WORLD_DOCS, DOCS_FILE]],
	[BINDINGS_DOCS_NAMER, [DOCS_FILE]],
]);

/**
 * Whether `file` may name `specifier` of the bindings package. Only the two
 * reader modules may, and only for data files: the package root, `/world`
 * and every other path stay refused everywhere.
 */
export function bindingsDataImportAllowed(file: string, specifier: string): boolean {
	return BINDINGS_DATA_ALLOWED.get(file)?.some((allows) => allows(specifier)) ?? false;
}

/**
 * The packages that declare `@spellkave/bindings`: world-client for the client
 * code, author-tools for the data files. Both must pin the same exact version,
 * or pnpm installs two and the tools describe another world API than the
 * client speaks. Returns one message per problem.
 */
export function bindingsPinProblems(declared: Readonly<Record<string, string | undefined>>): string[] {
	const problems: string[] = [];
	for (const [name, version] of Object.entries(declared)) {
		if (version === undefined) problems.push(`${name} does not declare ${bindings}`);
		else if (!/^\d+\.\d+\.\d+$/.test(version))
			problems.push(`${name} declares ${bindings} as '${version}', not an exact version`);
	}
	const versions = new Set(Object.values(declared).filter((v) => v !== undefined));
	if (versions.size > 1)
		problems.push(
			`${bindings} pins differ: ${Object.entries(declared).map(([name, v]) => `${name} ${v}`).join(", ")}; a bump changes all of them`,
		);
	return problems;
}

function checkPinnedVersions() {
	const declared = Object.fromEntries(
		[sdk, authorTools].map((dir) => {
			const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
			return [manifest.name as string, manifest.dependencies?.[bindings] as string | undefined];
		}),
	);
	assert.deepEqual(bindingsPinProblems(declared), []);
}

function checkDependencyDeclarations() {
	const violations: string[] = [];
	for (const dir of [dirname(packagesDir), ...manifests]) {
		// author-tools declares the package for its two data readers only;
		// the consumer check below refuses every other import from it.
		if (dir === sdk || dir === authorTools) continue;
		const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
		for (const field of [
			"dependencies",
			"devDependencies",
			"peerDependencies",
			"optionalDependencies",
		]) {
			if (Object.hasOwn(manifest[field] ?? {}, bindings))
				violations.push(`${manifest.name}:${field}`);
		}
	}
	assert.deepEqual(violations, []);
}

function checkConsumerAccess() {
	const sourceDirs = [
		...manifests.filter((dir) => dir !== sdk),
		join(dirname(packagesDir), "scripts"),
	];
	const files = sourceDirs.flatMap((dir) =>
		ts.sys.readDirectory(
			dir,
			[".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"],
			["**/node_modules/**", "**/dist/**"],
		),
	);
	const program = ts.createProgram(files, {
		target: ts.ScriptTarget.ESNext,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		allowJs: true,
		skipLibCheck: true,
	});
	for (const app of ["spellkave-player-mcp", "spellkave-cli"])
		assert.deepEqual(programSdkViolations(program, join(packagesDir, app, "src")), []);
	const checker = program.getTypeChecker();
	const violations: string[] = [];
	const isGenerated = (file: string) => file.includes("/@spellkave/bindings/");
	// These files name the package for reporting or testing this guard. They
	// import nothing from it; generated member access remains guarded.
	const namesOnly = new Set([
		join(dirname(packagesDir), "scripts/lib/docs-reference.mjs"),
		// Package provenance in prepared docs is data, never a bindings import.
		join(packagesDir, "spellkave-author-tools/src/docs-front-matter.ts"),
		join(packagesDir, "spellkave-author-tools/src/docs-pages.generated.ts"),
		// Reads the world-client manifest's pin for benchmark provenance only.
		join(dirname(packagesDir), "scripts/benchmark-dm-orientation.mjs"),
		// Reports the world-client manifest's dependency pin; never imports bindings.
		join(packagesDir, "spellkave-cli/src/package-version.ts"),
		join(packagesDir, "spellkave-cli/src/version-operation.ts"),
		join(packagesDir, "spellkave-cli/src/__tests__/version-operation.test.ts"),
		join(dirname(packagesDir), "scripts/check-packed-sdk-npm.mjs"),
		// Rewrites the pinned version for the scheduled bump workflow.
		join(dirname(packagesDir), "scripts/bump-bindings.mjs"),
		join(dirname(packagesDir), "scripts/__tests__/schema-contract.test.ts"),
		join(dirname(packagesDir), "scripts/check-package-graph.mjs"),
		join(dirname(packagesDir), "scripts/package-graph.allowed.mjs"),
		join(dirname(packagesDir), "scripts/__tests__/package-graph.test.mjs"),
		fileURLToPath(import.meta.url),
	]);
	const isConnectionMember = (node: ts.Expression, name: string) => {
		const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
		const property = type.getProperty(name);
		// SDK reader results may preserve the schema's row types. Guard the
		// generated transport and table accessors, which live on the binding entry.
		if (
			property?.declarations?.some((d) => {
				const declaration = d.getSourceFile().fileName;
				return isGenerated(declaration) && /\/index\.(?:d\.)?ts$/.test(declaration);
			})
		)
			return true;
		// Inherited socket members are declared by the SpacetimeDB client.
		return (
			type.getSymbol()?.declarations?.some((d) => isGenerated(d.getSourceFile().fileName)) &&
			property?.declarations?.some((d) => d.getSourceFile().fileName.includes("/spacetimedb/"))
		);
	};
	for (const file of files) {
		const source = program.getSourceFile(file);
		if (!source) continue;
		// Metadata may name the seam, but an actual import in one of these
		// files still fails; generated member access is always checked below.
		const namesOnlyFile = namesOnly.has(file) && !ts.preProcessFile(source.text, true, true)
			.importedFiles.some(({ fileName }) => namesBindings(fileName));
		const report = (node: ts.Node) => {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
			violations.push(
				`${relative(packagesDir, file)}:${line + 1} ${node.getText(source).slice(0, 100)}`,
			);
		};
		function visit(node: ts.Node) {
			if (
				ts.isStringLiteralLike(node) &&
				!namesOnlyFile &&
				namesBindings(node.text) &&
				!bindingsDataImportAllowed(file, node.text)
			)
				report(node);
			// A template names the package by its fixed head, e.g.
			// `@spellkave/bindings/docs/${path}`; judge it as one such path.
			if (
				ts.isTemplateExpression(node) &&
				!namesOnlyFile &&
				namesBindings(node.head.text) &&
				!bindingsDataImportAllowed(file, `${node.head.text}x`)
			)
				report(node);
			if (
				ts.isPropertyAccessExpression(node) &&
				isConnectionMember(node.expression, node.name.text)
			)
				report(node);
			if (
				ts.isElementAccessExpression(node) &&
				ts.isStringLiteralLike(node.argumentExpression) &&
				isConnectionMember(node.expression, node.argumentExpression.text)
			)
				report(node);
			if (
				ts.isBindingElement(node) &&
				ts.isObjectBindingPattern(node.parent) &&
				ts.isVariableDeclaration(node.parent.parent) &&
				node.parent.parent.initializer
			) {
				const name = node.propertyName ?? node.name;
				if (
					(ts.isIdentifier(name) || ts.isStringLiteralLike(name)) &&
					isConnectionMember(node.parent.parent.initializer, name.text)
				)
					report(node);
			}
			ts.forEachChild(node, visit);
		}
		visit(source);
	}
	assert.deepEqual(violations, []);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	checkDependencyDeclarations();
	checkPinnedVersions();
	checkConsumerAccess();
	console.log("Bindings dependency and consumer access seam passed.");
}
