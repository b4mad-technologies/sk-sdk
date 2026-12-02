import ts from "typescript";
import { TOOL_CONTRACTS } from "../../packages/spellkave-tool-contracts/src/metadata.ts";
import * as schemas from "../../packages/spellkave-tool-contracts/src/schemas.ts";

const bySchema = new Map();
const byName = new Map();
for (const { name, description, parameters } of TOOL_CONTRACTS) {
  byName.set(name, description);
  const related = bySchema.get(parameters) ?? [];
  related.push({ name, description });
  bySchema.set(parameters, related);
}

const schemaSources = /\/spellkave-tool-contracts\/src\/(?:schemas|authoring-schemas|authoring-tool-names|grant-schemas|scene-schemas)\.ts$/;

export function contractDescription(symbol, checker) {
  for (const declaration of symbol.declarations ?? []) {
    if (!schemaSources.test(declaration.getSourceFile().fileName)) continue;
    if (ts.isVariableDeclaration(declaration)) {
      const value = schemas[symbol.name];
      if (typeof value === "string" && byName.has(value)) return byName.get(value);
      const contracts = bySchema.get(value);
      if (contracts?.length === 1) return contracts[0].description;
      if (contracts?.length) {
        return contracts.map(({ name, description }) => `- \`${name}\` — ${description}`).join("\n");
      }
    }
    // A type alias inferred directly from a parameter schema shares that
    // schema's contract. Resolve the queried symbol instead of inferring
    // the relationship from a naming convention.
    if (ts.isTypeAliasDeclaration(declaration) && ts.isTypeReferenceNode(declaration.type)
      && declaration.type.typeName.getText() === "Static"
      && declaration.type.typeArguments?.length === 1) {
      const [argument] = declaration.type.typeArguments;
      if (ts.isTypeQueryNode(argument)) {
        const queried = checker.getSymbolAtLocation(argument.exprName);
        if (queried && queried !== symbol) {
          const schema = queried.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(queried) : queried;
          if (schema.declarations?.some(ts.isVariableDeclaration)) return contractDescription(schema, checker);
        }
      }
    }
  }
  return "";
}
