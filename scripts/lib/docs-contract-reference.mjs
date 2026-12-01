import { contractFieldsPage, generatedFiles, publicDescription } from "../generate-contract-schemas.ts";
import { TOOL_CONTRACTS, TOOL_ROLE_ROSTERS } from "../../packages/spellkave-tool-contracts/src/metadata.ts";
import acknowledgements from "../../packages/spellkave-tool-contracts/src/tool-contracts.breaking-acknowledged.json" with { type: "json" };
import importMoves from "./reference-import-moves.json" with { type: "json" };
import { generated } from "./docs-reference.mjs";

const toolDirectory = "packages/spellkave-tool-contracts";
const eventDirectory = "packages/spellkave-world-events";
const prefix = "docs/reference/";
const schemaSources = "the JSON Schemas produced by scripts/generate-contract-schemas.ts";
const code = (text) => "`" + text.replaceAll("|", "\\|") + "`";
const schemaLink = ({ title, file }) => `[${code(title)}](../../${file})`;

function contractsPage(schemas, toolNames) {
  const events = schemas.filter(({ file }) => file.startsWith(eventDirectory));
  const tools = schemas.filter(({ file }) => file.startsWith(toolDirectory));
  return [
    "# Contract schemas", "", generated(schemaSources), "",
    "[Contract field sources](contract-fields.md) explains the `x-source` annotations.", "",
    "## World events and action results", "", ...events.map((schema) => `- ${schemaLink(schema)}`), "",
    "## Tool parameters", "", ...tools.filter(({ title }) => toolNames.has(title)).map((schema) => `- ${schemaLink(schema)}`), "",
    "## Tool result rows", "", ...tools.filter(({ title }) => !toolNames.has(title)).map((schema) => `- ${schemaLink(schema)}`), "",
  ].join("\n");
}

function playerToolsPage(schemas) {
  const toolSchemas = new Map(schemas.map((schema) => [schema.title, schema]));
  const descriptions = new Map(TOOL_CONTRACTS.map(({ name, description }) => [name, description]));
  const roles = ["PLAYER", "DM"];
  return [
    "# Player and DM tool reference", "",
    generated(`${toolDirectory}/src/contracts-metadata.json and ${schemaSources}`), "",
    "[Contract field sources](contract-fields.md#tool-parameters) traces tool parameters to their definitions.", "",
    ...roles.flatMap((role) => [
      `## ${role}`, "",
      ...TOOL_ROLE_ROSTERS[role].flatMap((name) => [
        `### ${name} (${role})`, "",
        publicDescription(descriptions.get(name)), "",
        `Parameter schema: ${schemaLink(toolSchemas.get(name))}.`, "",
      ]),
    ]),
  ].join("\n");
}

function termsPage(schemas) {
  const terms = new Map();
  for (const { schema, title, file } of schemas) visit(schema, title, "", file);
  function visit(node, context, path, file, term) {
    if (term && node["x-source"] !== undefined) {
      const sources = [node["x-source"]].flat().map(code).join(", ");
      const usages = terms.get(term) ?? new Map();
      const usage = `[${code(context)}](../../${file})${path ? ` (${code(path)})` : ""}`;
      usages.set(usage, sources);
      terms.set(term, usages);
    }
    for (const [name, field] of Object.entries(node.properties ?? {})) {
      visit(field, context, path ? `${path}.${name}` : name, file, name);
    }
    for (const [pattern, field] of Object.entries(node.patternProperties ?? {})) {
      visit(field, context, `${path}{${pattern}}`, file, pattern);
    }
    if (typeof node.additionalProperties === "object") {
      visit(node.additionalProperties, context, `${path}{*}`, file, term);
    }
    if (node.items) visit(node.items, context, `${path}[]`, file, term);
    node.prefixItems?.forEach((item, index) => visit(item, context, `${path}[${index}]`, file, term));
    for (const variant of [...node.oneOf ?? [], ...node.anyOf ?? [], ...node.allOf ?? []]) {
      const kind = variant.properties?.kind?.const;
      visit(variant, typeof kind === "string" ? `${context} / ${kind}` : context, path, file);
    }
  }

  return [
    "# Contract terms", "", generated(`${schemaSources} and their x-source annotations`), "",
    "`server:` identifies a server column or reducer argument. `derived` identifies an SDK-owned value.", "",
    ...[...terms.keys()].sort().flatMap((term) => [
      `## ${code(term)}`, "", "| Used in | Source |", "| --- | --- |",
      ...[...terms.get(term)].map(([usage, sources]) => `| ${usage} | ${sources} |`), "",
    ]),
  ].join("\n");
}

function migrationPage() {
  function renderValue(label, value) {
    if (value === undefined) return [`**${label}** Absent.`, ""];
    if (value !== null && typeof value === "object") return [`**${label}**`, "", "```json", JSON.stringify(value, null, 2), "```", ""];
    return [`**${label}** ${code(JSON.stringify(value))}`, ""];
  }
  return [
    "# Migration", "",
    generated(`scripts/lib/reference-import-moves.json and ${toolDirectory}/src/tool-contracts.breaking-acknowledged.json`), "",
    "## Import paths", "",
    "Where a former entry point covered several responsibilities, choose the current entry point that owns the API you use. See [ADR-0125](../../adr/0125-tool-package-graph-migration-contract.md#decision) for those responsibilities.", "",
    "| Former import | Current import |", "| --- | --- |",
    ...importMoves.map(([from, to]) => `| ${code(from)} | ${to.map(code).join(", ") || "No direct public replacement"} |`), "",
    "## Acknowledged contract changes", "",
    "Paths identify changed schema fields or roster entries.", "",
    ...acknowledgements.entries.flatMap(({ tool, field, from, to, reason }) => [
      `### ${code(tool)} · ${code(field)}`, "",
      ...renderValue("Before", from),
      ...renderValue("After", to),
      publicDescription(reason), "",
    ]),
  ].join("\n");
}

export function contractReferencePages() {
  const artifacts = generatedFiles();
  const schemas = [...artifacts].filter(([file]) => file.endsWith(".json")).map(([file, text]) => {
    const schema = JSON.parse(text);
    return { file, schema, title: schema.title };
  });
  const toolNames = new Set(TOOL_CONTRACTS.map(({ name }) => name));
  return new Map([
    [contractFieldsPage, artifacts.get(contractFieldsPage)],
    [prefix + "contracts.md", contractsPage(schemas, toolNames)],
    [prefix + "player-tools.md", playerToolsPage(schemas)],
    [prefix + "terms.md", termsPage(schemas)],
    [prefix + "migration.md", migrationPage()],
  ]);
}
