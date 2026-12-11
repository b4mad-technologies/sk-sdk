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

export function namesBindings(specifier: string): boolean {
	return /(?:^|\/)@spellkave\/bindings(?:\/|$)/.test(specifier);
}

function checkDependencyDeclarations() {
	const violations: string[] = [];
	for (const dir of [dirname(packagesDir), ...manifests]) {
		if (dir === sdk) continue;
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
		// Reads the world-client manifest's pin for benchmark provenance only.
		join(dirname(packagesDir), "scripts/benchmark-dm-orientation.mjs"),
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
				namesBindings(node.text)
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
	checkConsumerAccess();
	console.log("Bindings dependency and consumer access seam passed.");
}
