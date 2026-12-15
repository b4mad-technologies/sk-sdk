import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

export interface SurfaceException { id: string; fingerprint: string; reason: string }
const selectors = new Set(["command", "subcommand", "toolName"]);
const registrations = new Set(["registerTool", "registerOn"]);

/** Inspect routing/registration nodes in every production adapter file, including new files. */
export function inventorySource(file: string, text: string): SurfaceException[] {
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
	const printer = ts.createPrinter({ removeComments: true });
	const print = (node: ts.Node) => printer.printNode(ts.EmitHint.Unspecified, node, source);
	const findings: SurfaceException[] = [], occurrences = new Map<string, number>();
	function contains(node: ts.Node, predicate: (node: ts.Node) => boolean): boolean {
		return predicate(node) || ts.forEachChild(node, child => contains(child, predicate)) === true;
	}
	function selected(node: ts.Node) {
		return contains(node, child => ts.isIdentifier(child) && selectors.has(child.text) ||
			ts.isElementAccessExpression(child) && ts.isIdentifier(child.expression) && ["argv", "rest"].includes(child.expression.text));
	}
	function concrete(node: ts.Node) {
		return contains(node, child => ts.isStringLiteral(child) || ts.isIdentifier(child) && /(?:_TOOL|_COMMAND)$/.test(child.text));
	}
	function add(node: ts.Node, label: string) {
		const count = occurrences.get(label) ?? 0; occurrences.set(label, count + 1);
		findings.push({ id: `${file}#${label}${count ? `:${count}` : ""}`,
			fingerprint: createHash("sha256").update(print(node)).digest("hex"),
			reason: "Existing per-command/tool routing or registration; migrate to registry metadata to remove." });
	}
	function visit(node: ts.Node) {
		// No dependency on enclosing function syntax: declarations, arrows, methods
		// and module-level dispatch all go through the same AST walk.
		if (ts.isIfStatement(node) && selected(node.expression) && concrete(node.expression)) add(node, `if ${print(node.expression)}`);
		if (ts.isSwitchStatement(node) && selected(node.expression)) for (const clause of node.caseBlock.clauses) if (ts.isCaseClause(clause)) add(clause, `case ${print(node.expression)}=${print(clause.expression)}`);
		if (ts.isConditionalExpression(node) && selected(node.condition) && concrete(node.condition)) add(node, `conditional ${print(node.condition)}`);
		if (ts.isCallExpression(node)) {
			const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : ts.isIdentifier(node.expression) ? node.expression.text : "";
			if (registrations.has(callee) && node.arguments[ts.isPropertyAccessExpression(node.expression) ? 0 : 1] && concrete(node.arguments[ts.isPropertyAccessExpression(node.expression) ? 0 : 1]!)) add(node, `registration ${print(node.expression)}`);
		}
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /^(?:VALIDATION|RENDERING|PREPARATION)_FILE_COMMANDS$/.test(node.name.text)) add(node, `table ${node.name.text}`);
		ts.forEachChild(node, visit);
	}
	visit(source);
	return findings;
}
export function sourceExceptions(root: string): SurfaceException[] {
	const findings: SurfaceException[] = [];
	for (const directory of ["packages/spellkave-cli/src", "packages/spellkave-player-mcp/src"]) {
		function walk(path: string) {
			for (const entry of readdirSync(path, { withFileTypes: true })) {
				if (entry.name === "__tests__") continue;
				const file = join(path, entry.name);
				if (entry.isDirectory()) walk(file);
				else if (entry.name.endsWith(".ts")) findings.push(...inventorySource(relative(root, file).replaceAll("\\", "/"), readFileSync(file, "utf8")));
			}
		}
		walk(join(root, directory));
	}
	return findings.sort((a, b) => a.id.localeCompare(b.id));
}
