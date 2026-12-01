import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, test } from "vitest";

const packagesDir = fileURLToPath(new URL("../../../", import.meta.url));
const bindings = "@spellkave/bindings";
const manifests = readdirSync(packagesDir, { withFileTypes: true })
	.filter(
		(entry) =>
			entry.isDirectory() && ts.sys.fileExists(join(packagesDir, entry.name, "package.json")),
	)
	.map((entry) => join(packagesDir, entry.name));
const sdk = join(packagesDir, "spellkave-sdk");

function namesBindings(specifier: string): boolean {
	return /(?:^|\/)@spellkave\/bindings(?:\/|$)/.test(specifier);
}

test("the bindings guard recognizes direct imports through a filesystem path", () => {
	expect(
		namesBindings("../../spellkave-sdk/node_modules/@spellkave/bindings/dist/world/index.js"),
	).toBe(true);
	expect(namesBindings("@spellkave/bindings-fixture")).toBe(false);
});

test("only the SDK declares the generated bindings dependency", () => {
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
	expect(violations).toEqual([]);
});

test("workspace consumers access the generated bindings through the SDK", () => {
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
	const checker = program.getTypeChecker();
	const violations: string[] = [];
	const isGenerated = (file: string) => file.includes("/@spellkave/bindings/");
	// The documentation generator names the package to report who depends on
	// it. It imports nothing from it; member access stays guarded there too.
	const namesOnly = new Set([join(dirname(packagesDir), "scripts/lib/docs-reference.mjs")]);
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
		const report = (node: ts.Node) => {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
			violations.push(
				`${relative(packagesDir, file)}:${line + 1} ${node.getText(source).slice(0, 100)}`,
			);
		};
		function visit(node: ts.Node) {
			if (
				ts.isStringLiteralLike(node) &&
				!namesOnly.has(file) &&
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
	expect(violations).toEqual([]);
}, 60_000);
