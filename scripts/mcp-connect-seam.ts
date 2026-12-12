import ts from "typescript";

/** Programs resolve local profiles/credentials/paths. Session owns all world access.
 * Keep this list explicit: adding a reader/reducer here defeats the host boundary. */
export const PROGRAM_SDK_IMPORTS = {
	"@spellkave/world-client": [
		"appConfigFile", "checkedProfileFile", "CONNECT_TOKEN_ENV", "ENV_OVERRIDE_ROOT",
		"isLocalNodeProfile", "localNodeProfileName", "PersonaProfile", "ProfileSource",
		"ResolvedConnection", "SPACETIME_CONFIG_PATH_ENV",
	],
	// Pure credential identity labels; no connection, reader or reducer capability.
	"@spellkave/world-client/profiles": [
		"WorldIdentity", "WorldIdentityError", "worldIdentityFromAccessToken", "sameWorldIdentity",
	],
	"@spellkave/world-client/node": [
		"currentWorktreeRoot", "listProfileNames", "loadProfileFromDisk", "readCurrentContext",
		"readLastUsedProfile", "resolveCliPaths", "resolveConnection", "resolveCredential",
		"resolveSpacetimeClientCredentialToken", "resolveSpacetimeConfigPathToken",
		"resolveCredentialAsync", "resolveSpacetimeLoginToken", "writeCurrentContext", "writeLastUsedProfile",
	],
} as const;
const allowedNames = new Set<string>(Object.values(PROGRAM_SDK_IMPORTS).flat());
const sdkModule = (name: string) => name === "@spellkave/world-client" || name.startsWith("@spellkave/world-client/");
const isTest = (file: string) => /\/(?:__tests__|tests|testing|fixtures|behaviour)\/|\.(?:test|spec)\.[^/]+$/.test(file);

/** Resolve aliases and facade exports too; spelling a world capability differently
 * must not hide it. Namespace, star, dynamic and require imports carry whole modules. */
export function programSdkViolations(program: ts.Program, root: string): string[] {
	const checker = program.getTypeChecker();
	const violations: string[] = [];
	function forbidden(symbol: ts.Symbol | undefined, seen = new Set<ts.Symbol>()): boolean {
		if (!symbol || seen.has(symbol)) return false;
		seen.add(symbol);
		if (symbol.flags & ts.SymbolFlags.Alias) return forbidden(checker.getAliasedSymbol(symbol), seen);
		if (symbol.declarations?.some((d) => /\/spellkave-world-client\/src\//.test(d.getSourceFile().fileName)))
			return !allowedNames.has(symbol.name);
		return symbol.declarations?.some((d) => ts.isVariableDeclaration(d) && d.initializer &&
			forbidden(checker.getSymbolAtLocation(d.initializer), seen)) ?? false;
	}
	function moduleForbidden(node: ts.Node): boolean {
		const symbol = checker.getSymbolAtLocation(node);
		return !!symbol && checker.getExportsOfModule(symbol).some((entry) => forbidden(entry));
	}
	for (const source of program.getSourceFiles()) {
		if (!source.fileName.startsWith(root + "/") || source.isDeclarationFile || isTest(source.fileName)) continue;
		const report = (node: ts.Node) => {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart());
			violations.push(`${source.fileName}:${line + 1}: SDK world access must be owned by session; only profile/credential/path imports are allowed`);
		};
		function visit(node: ts.Node): void {
			if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
				const specifier = node.moduleSpecifier;
				const direct = ts.isStringLiteralLike(specifier) && sdkModule(specifier.text);
				const names = direct ? PROGRAM_SDK_IMPORTS[specifier.text as keyof typeof PROGRAM_SDK_IMPORTS] as readonly string[] | undefined : undefined;
				const clause = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
				if (ts.isImportDeclaration(node) && node.importClause?.name && (direct || moduleForbidden(specifier))) report(node);
				if (clause && (ts.isNamedImports(clause) || ts.isNamedExports(clause))) {
					for (const entry of clause.elements) {
						if (direct ? !names?.includes((entry.propertyName ?? entry.name).text) : forbidden(checker.getSymbolAtLocation(entry.name))) report(entry);
					}
				} else if (direct || moduleForbidden(specifier)) report(node);
			}
			if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
				const argument = node.moduleReference.expression;
				if (argument && ((ts.isStringLiteralLike(argument) && sdkModule(argument.text)) || moduleForbidden(argument))) report(node);
			}
			if (ts.isCallExpression(node) && node.arguments[0] && (
				node.expression.kind === ts.SyntaxKind.ImportKeyword ||
				(ts.isIdentifier(node.expression) && node.expression.text === "require")
			)) {
				const argument = node.arguments[0];
				if ((ts.isStringLiteralLike(argument) && sdkModule(argument.text)) || moduleForbidden(argument)) report(node);
			}
			if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
				const specifier = node.argument.literal.text;
				if (sdkModule(specifier)) {
					const names = PROGRAM_SDK_IMPORTS[specifier as keyof typeof PROGRAM_SDK_IMPORTS] as readonly string[] | undefined;
					if (!node.qualifier || !names?.includes(node.qualifier.getText())) report(node);
				}
			}
			ts.forEachChild(node, visit);
		}
		visit(source);
	}
	return [...new Set(violations)];
}
