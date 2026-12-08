import ts from "typescript";

/** Inspect resolved function declarations, so aliases/forwarders cannot hide SDK connect.
 * Runtime namespace/star/dynamic SDK imports carry that capability too. Type-only references
 * are allowed; MCP server.connect(transport) resolves to a different declaration. */
export function mcpConnectViolations(program: ts.Program, root: string): string[] {
	const checker = program.getTypeChecker();
	const violations: string[] = [];
	function isConnect(type: ts.Type): boolean {
		return type.getCallSignatures().some((signature) => {
			const declaration = signature.getDeclaration();
			return declaration && ts.isFunctionDeclaration(declaration) && declaration.name?.text === "connect" &&
				/\/spellkave-sdk\/src\/connection\.ts$/.test(declaration.getSourceFile().fileName);
		});
	}
	function moduleHasConnect(node: ts.Node): boolean {
		const symbol = checker.getSymbolAtLocation(node);
		return !!symbol && checker.getExportsOfModule(symbol).some((entry) => {
			const target = entry.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(entry) : entry;
			return isConnect(checker.getTypeOfSymbolAtLocation(target, node));
		});
	}
	for (const source of program.getSourceFiles()) {
		if (!source.fileName.startsWith(root + "/") || source.isDeclarationFile) continue;
		const report = (node: ts.Node) => {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart());
			violations.push(`${source.fileName}:${line + 1}: SDK connect must be owned by session`);
		};
		function visit(node: ts.Node): void {
			if (ts.isTypeNode(node)) return;
			if (ts.isImportDeclaration(node)) {
				if (node.importClause?.isTypeOnly) return;
				const bindings = node.importClause?.namedBindings;
				if (bindings && ts.isNamespaceImport(bindings) && moduleHasConnect(node.moduleSpecifier)) report(node);
			}
			if (ts.isImportSpecifier(node) && node.isTypeOnly) return;
			if (ts.isExportDeclaration(node)) {
				if (node.isTypeOnly) return;
				if ((!node.exportClause || ts.isNamespaceExport(node.exportClause)) && node.moduleSpecifier && moduleHasConnect(node.moduleSpecifier)) report(node);
			}
			if (ts.isExportSpecifier(node) && node.isTypeOnly) return;
			if (ts.isCallExpression(node) && node.arguments[0] && (
				(node.expression.kind === ts.SyntaxKind.ImportKeyword && moduleHasConnect(node.arguments[0])) ||
				(ts.isIdentifier(node.expression) && node.expression.text === "require" &&
					ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text === "@spellkave/sdk")
			)) report(node);
			if ((ts.isIdentifier(node) && (ts.isImportSpecifier(node.parent) || ts.isExportSpecifier(node.parent))) && isConnect(checker.getTypeAtLocation(node))) report(node);
			ts.forEachChild(node, visit);
		}
		visit(source);
	}
	return [...new Set(violations)];
}
