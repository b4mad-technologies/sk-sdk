import { isDeepStrictEqual } from "node:util";
import { contractFieldsPage, generatedFiles, publicDescription } from "../generate-contract-schemas.ts";
import { TOOL_CONTRACTS, TOOL_ROLE_ROSTERS } from "../../packages/spellkave-tool-contracts/src/metadata.ts";
import { variantLabel } from "../../packages/spellkave-tool-contracts/src/contract-guard.ts";
import acknowledgements from "../../packages/spellkave-tool-contracts/src/tool-contracts.breaking-acknowledged.json" with { type: "json" };
import importMoves from "./reference-import-moves.json" with { type: "json" };
import { generated } from "./docs-reference.mjs";

const toolDirectory = "packages/spellkave-tool-contracts";
const eventDirectory = "packages/spellkave-world-model";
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
    generated(`the tool declarations beside the parameter schemas in ${toolDirectory}/src and ${schemaSources}`), "",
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
  for (const { schema, title, file } of schemas) visit(schema, { title, file }, "", "");
  function visit(node, schema, context, path, term) {
    if (term && node["x-source"] !== undefined) {
      const usages = terms.get(term) ?? [];
      usages.push({ ...schema, context, path, sources: [node["x-source"]].flat() });
      terms.set(term, usages);
    }
    for (const [name, field] of Object.entries(node.properties ?? {})) {
      visit(field, schema, context, path ? `${path}.${name}` : name, name);
    }
    if (typeof node.additionalProperties === "object") {
      visit(node.additionalProperties, schema, context, `${path}{*}`, term);
    }
    if (node.items) visit(node.items, schema, context, `${path}[]`, term);
    node.prefixItems?.forEach((item, index) => visit(item, schema, context, `${path}[${index}]`, term));
    for (const variant of [...node.oneOf ?? [], ...node.anyOf ?? [], ...node.allOf ?? []]) {
      const kind = variant.properties?.kind?.const;
      const location = typeof kind === "string" ? [context, kind].filter(Boolean).join(" / ") : context;
      visit(variant, schema, location, path);
    }
  }

  function usageLinks(usages) {
    const links = [...Map.groupBy(usages, ({ file }) => file)].map(([file, entries]) => {
      const locations = new Set(entries.map(({ context, path, sources }) =>
        `${[context, path].filter(Boolean).join(" / ")} (${sources.join(", ")})`));
      const tooltip = [...locations].join("; ").replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("|", "&#124;");
      return `[${code(entries[0].title)}](../../${file} "${tooltip}")`;
    });
    const visible = links.slice(0, 5).join(", ");
    const more = links.slice(5);
    return more.length
      ? `${visible}<details><summary>${more.length} more schemas</summary>${more.join(", ")}</details>`
      : visible;
  }

  const serverRows = [];
  const derivedRows = [];
  for (const term of [...terms.keys()].sort()) {
    const usages = terms.get(term);
    const server = usages.filter(({ sources }) => sources.some((source) => source.startsWith("server:")));
    const derived = usages.filter(({ sources }) => sources.includes("derived"));
    if (server.length) {
      const sources = [...new Set(server.flatMap(({ sources }) => sources.filter((source) => source.startsWith("server:"))))].sort();
      const mixed = derived.length ? ` · Derived: ${usageLinks(derived)}` : "";
      serverRows.push(`| ${code(term)} | ${sources.map(code).join(", ")} | ${usageLinks(server)}${mixed} |`);
    } else {
      derivedRows.push(`| ${code(term)} | ${usageLinks(derived)} |`);
    }
  }

  return [
    "# Contract terms", "", generated(`${schemaSources} and their x-source annotations`), "",
    "Each link opens the schema. Its tooltip names the field paths and their sources.", "",
    "## Server fields", "",
    "`server:` identifies a server column or reducer argument. Some names also occur in SDK-derived fields.", "",
    "| Term | Server source(s) | Used in |", "| --- | --- | --- |", ...serverRows, "",
    "## SDK-derived fields", "",
    "| Term | Used in |", "| --- | --- |", ...derivedRows, "",
  ].join("\n");
}

function migrationPage(schemas) {
  const changes = Map.groupBy(acknowledgements.entries, ({ tool }) => tool);
  const toolSchemas = new Map(schemas.map(({ title, schema }) => [title, schema]));
  const renames = Map.groupBy(importMoves.parameterRenames, ([tool]) => tool);
  for (const [tool, fields] of renames) {
    const properties = toolSchemas.get(tool)?.properties ?? {};
    const removed = changes.get(tool)?.filter(({ field, to, toDigest }) =>
      field.startsWith("parameters.properties.") && to == null && !toDigest) ?? [];
    const oldNames = new Set();
    const newNames = new Set();
    for (const [, oldName, newName] of fields) {
      const previous = removed.find(({ field }) => field === `parameters.properties.${oldName}`)?.from;
      const next = properties[newName];
      const shape = ({ description, "x-source": source, ...constraints }) => constraints;
      if (!previous || !next || Object.hasOwn(properties, oldName) ||
          oldNames.has(oldName) || newNames.has(newName) ||
          !isDeepStrictEqual(shape(previous), shape(next))) {
        throw new Error(`Invalid parameter rename for ${tool}: ${oldName} → ${newName}. Check the acknowledged removal and current schema.`);
      }
      oldNames.add(oldName);
      newNames.add(newName);
    }
  }

  const union = (names) => names.map(code).join(" or ");

  function summarize(tool, entries) {
    if (entries.some(({ field, to }) => field === "<tool>" && to == null)) {
      return "Stop calling this removed tool.";
    }
    const fields = renames.get(tool) ?? [];
    const actions = new Set(fields.map(([, from, to]) => `Rename ${code(from)} to ${code(to)}`));
    const unionPaths = new Set(entries.filter(({ field }) => field.endsWith(".anyOf")).map(({ field }) => field.slice(0, -6)));
    // An object variant is named by the first property it fixes to a constant, such as `primitive: "Spawn"`.
    // A union acknowledged by digest carries the same labels in its `variants`.
    const labels = (value, digest) => Array.isArray(value) ? value.map(variantLabel) : digest?.variants;
    const required = [];
    const removed = [];

    for (const { field, from, to, fromDigest, toDigest, reason } of entries) {
      const path = field.replace(/^parameters\./, "").replace(/(^|\.)properties\./g, "$1").replaceAll(".items", "[]");
      if (field.startsWith("roles.") && to == null) {
        const roles = TOOL_CONTRACTS.find(({ name }) => name === tool)?.roles ?? [];
        actions.add(roles.length ? `Call from ${roles.map(code).join(" or ")}` : `Remove from the ${code(from)} roster`);
      } else if (path.startsWith("required.") && from === false && to === true) {
        required.push(code(path.slice("required.".length)));
      } else if (field.startsWith("parameters.properties.") && !path.includes(".") && to == null && !toDigest) {
        if (!fields.some(([, oldName]) => oldName === path)) removed.push(code(path));
      } else if (field.endsWith(".type") && typeof to === "string") {
        actions.add(typeof from === "string"
          ? `Use ${code(to)} instead of ${code(from)} for ${code(path.slice(0, -5))}`
          : `Use ${code(to)} for ${code(path.slice(0, -5))}`);
      } else if (field.endsWith(".type") && unionPaths.has(field.slice(0, -5))) {
        // The replacement union is documented in its own acknowledgement.
      } else if (field === "parameters.anyOf") {
        // A root constraint refines allowed calls, rather than a named field's value.
        actions.add(publicDescription(reason).replace(/\.$/, ""));
      } else if (field.endsWith(".anyOf") && labels(to, toDigest)) {
        const name = code(path.slice(0, -6));
        const before = labels(from, fromDigest);
        const after = labels(to, toDigest);
        if (before && union(before) === union(after)) actions.add(publicDescription(reason).replace(/\.$/, ""));
        else actions.add(before
          ? `Read ${name} as ${union(after)} instead of ${union(before)}`
          : `Accept ${union(after)} for ${name}`);
      } else if (field.endsWith(".minimum") && typeof to === "number") {
        actions.add(`Use ${code(path.slice(0, -8))} ≥ ${code(String(to))}`);
      } else if (field.endsWith(".minLength") && to === 1) {
        actions.add(`Use a nonempty ${code(path.slice(0, -10))}`);
      } else {
        actions.add(publicDescription(reason).replace(/\.$/, ""));
      }
    }
    if (required.length) actions.add(`Supply ${required.join(", ")} (now required)`);
    if (removed.length) actions.add(`Remove ${removed.join(", ")}`);
    return [...actions].join(". ") + ".";
  }

  // Values longer than the inline limit are acknowledged by digest; name their kind, not their schema.
  function renderValue(label, value, digest) {
    if (digest) {
      const variants = digest.variants ? ` Variants: ${union(digest.variants)}.` : "";
      return [`**${label}** ${digest.summary.replace(/^./, (first) => first.toUpperCase())}, acknowledged by digest.${variants}`, ""];
    }
    if (value === undefined) return [`**${label}** Absent.`, ""];
    if (value !== null && typeof value === "object") return [`**${label}**`, "", "```json", JSON.stringify(value, null, 2), "```", ""];
    return [`**${label}** ${code(JSON.stringify(value))}`, ""];
  }
  const escapeHtml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return [
    "# Migration", "",
    generated(`scripts/lib/reference-import-moves.json, ${toolDirectory}/src/tool-contracts.breaking-acknowledged.json and ${schemaSources}`), "",
    "## Contract changes", "",
    "| Tool or contract | What to change |", "| --- | --- |",
    ...[...changes].map(([tool, entries]) => `| ${code(tool)} | ${summarize(tool, entries)} |`), "",
    "## Import paths", "",
    "Where a former entry point covered several responsibilities, choose the current entry point that owns the API you use. See [ADR-0125](../../adr/0125-tool-package-graph-migration-contract.md#decision) for those responsibilities.", "",
    "| Former import | Current import |", "| --- | --- |",
    ...importMoves.imports.map(([from, to]) => `| ${code(from)} | ${to.map(code).join(", ") || "No direct public replacement"} |`), "",
    "## Source directories", "",
    "These moves change repository paths; npm import paths change only where listed above.", "",
    "| Former directory | Current directory |", "| --- | --- |",
    ...importMoves.directories.map(([from, to]) => `| ${code(from)} | ${code(to)} |`), "",
    "## Acknowledgement details", "",
    ...acknowledgements.entries.flatMap(({ tool, field, from, to, fromDigest, toDigest, reason }) => [
      "<details>", `<summary><code>${escapeHtml(tool)}</code> · <code>${escapeHtml(field)}</code></summary>`, "",
      ...renderValue("Before", from, fromDigest),
      ...renderValue("After", to, toDigest),
      publicDescription(reason), "", "</details>", "",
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
    [prefix + "migration.md", migrationPage(schemas)],
  ]);
}
