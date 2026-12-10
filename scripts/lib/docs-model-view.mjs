// What a model is given for each Spellkave tool: the tool description, the
// parameter schema with its field descriptions, and the optional prompt
// snippet and guidelines. Rendered from the canonical role rosters so that
// tool documentation can be reviewed and rewritten tool by tool.
import {
  AUTHOR_TOOL_CONTRACTS, DM_TOOL_CONTRACTS, PLAYER_TOOL_CONTRACTS,
} from "../../packages/spellkave-tool-contracts/src/roster.ts";
import { generated } from "./docs-reference.mjs";

const directory = "docs/reference/model-view/";
const rosters = [
  { role: "PLAYER", file: "player.md", tools: PLAYER_TOOL_CONTRACTS },
  { role: "DM", file: "dm.md", tools: DM_TOOL_CONTRACTS },
  { role: "AUTHOR", file: "author.md", tools: AUTHOR_TOOL_CONTRACTS },
];
// Measured: the AUTHOR roster (194.6k characters) cost about 78k input tokens
// on a first DM call. Token figures on the generated pages are estimates.
const charsPerToken = 2.5;

// History noise: text that records how a contract came about rather than
// telling the model how to use the tool. Keep every pattern here.
export const noisePatterns = [
  { label: "#NNNN", pattern: /(?<![\w&])#\d{2,}\b/ },
  { label: "bead", pattern: /\b(?:bead\b|sk-(?!sdk\b)[a-z0-9]{3,5}(?:\.\d+)*(?![\w-]))/i },
  { label: "ADR", pattern: /\bADR[- ]?\d{2,}\b/i },
  { label: "file ref", pattern: /\b[\w./-]+\.(?:ts|rs|toml)\b/ },
  { label: "round N", pattern: /\bround \d+\b/i },
  { label: "mirrors", pattern: /\bmirror(?:s|ed|ing)?\b/i },
  { label: "brief/finding", pattern: /\b(?:Brief \d+|finding [A-Z]\d+|US\d+)\b/ },
];

function noise(text) {
  return noisePatterns.filter(({ pattern }) => pattern.test(text ?? "")).map(({ label }) => label);
}

// Markdown and Vue safe inline text. Code spans stay code spans; everything
// else is entity-escaped so that pipes, angle brackets, emphasis markers and
// `{{ }}` reach the reader as written. Line breaks become <br>. The docs site
// renders only allow-listed HTML tags, so code is never emitted as <code>.
const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "|": "&#124;", "{": "&#123;", "}": "&#125;",
  "*": "&#42;", "_": "&#95;", "[": "&#91;", "]": "&#93;", "\\": "&#92;", "`": "&#96;", "$": "&#36;", "~": "&#126;" };
// An underscore between word characters never starts emphasis, so identifiers stay readable.
const escapeText = (text) => text.replace(/[&<>|{}*[\]\\`$~]|(?<!\p{L}|\p{N})_|_(?!\p{L}|\p{N})/gu, (character) => entities[character])
  .replace(/\r?\n/g, "<br>");

// A Markdown code span. Inside a table cell a pipe needs a backslash; the site
// marks code containing `{{` as v-pre, so Vue does not interpolate it.
function code(text, table = true) {
  let body = text.replace(/\r?\n/g, " ");
  if (table) body = body.replaceAll("|", "\\|");
  const fence = "`".repeat(Math.max(0, ...[...body.matchAll(/`+/g)].map(([run]) => run.length)) + 1);
  const pad = /^[`\s]|[`\s]$/.test(body) ? " " : "";
  return fence + pad + body + pad + fence;
}

/** Description text with its code spans preserved. */
export function inline(text, table = true) {
  if (!text) return "";
  let out = "";
  let last = 0;
  for (const match of text.matchAll(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g)) {
    out += escapeText(text.slice(last, match.index));
    out += code(match[2], table);
    last = match.index + match[0].length;
  }
  return out + escapeText(text.slice(last));
}

function typeOf(node) {
  if (!node || typeof node !== "object") return "?";
  if (node.const !== undefined) return "const";
  const arms = node.anyOf ?? node.oneOf;
  if (arms?.every((arm) => arm.const !== undefined)) return "enum";
  if (arms) return arms.map(typeOf).join(" or ");
  if (node.type === "array" || node.items) return `array of ${node.items ? typeOf(node.items) : "any"}`;
  if (Array.isArray(node.type)) return node.type.join(" or ");
  if (node.type) return node.type;
  if (node.enum) return "enum";
  return "any";
}

function enumValues(node) {
  if (node.items && typeof node.items === "object") return enumValues(node.items);
  const arms = node.anyOf ?? node.oneOf;
  const values = node.const !== undefined ? [node.const] : node.enum ??
    (arms?.every((arm) => arm.const !== undefined) ? arms.map((arm) => arm.const) : undefined);
  return values?.map((value) => JSON.stringify(value)) ?? [];
}

// A union arm with object properties gets its own path segment, named by its
// discriminating constant where it has one.
function armLabel(arm, index, count) {
  const discriminator = Object.entries(arm.properties ?? {}).find(([, field]) => field.const !== undefined);
  return discriminator
    ? `⟨${discriminator[0]}=${JSON.stringify(discriminator[1].const)}⟩`
    : `⟨arm ${index + 1}/${count}⟩`;
}

// Every named field is listed, described or not, so gaps are visible.
// Array items and union arms are listed only when they carry a description.
function fields(schema) {
  const rows = [];
  if (schema.description !== undefined) {
    rows.push({ path: "(parameters)", type: typeOf(schema), required: "—", node: schema });
  }
  function visit(node, path, row) {
    if (!node || typeof node !== "object") return;
    if (row) rows.push({ path, ...row, node });
    const required = new Set(node.required ?? []);
    for (const [name, field] of Object.entries(node.properties ?? {})) {
      visit(field, path ? `${path}.${name}` : name, { type: typeOf(field), required: required.has(name) ? "yes" : "no" });
    }
    for (const [pattern, field] of Object.entries(node.patternProperties ?? {})) {
      visit(field, `${path}{${pattern}}`, { type: typeOf(field), required: "no" });
    }
    if (node.additionalProperties && typeof node.additionalProperties === "object") {
      visit(node.additionalProperties, `${path}{*}`, { type: typeOf(node.additionalProperties), required: "no" });
    }
    if (node.items && typeof node.items === "object") {
      const items = node.items;
      visit(items, `${path}[]`, items.description !== undefined ? { type: typeOf(items), required: "—" } : undefined);
    }
    const arms = node.anyOf ?? node.oneOf ?? [];
    arms.forEach((arm, index) => {
      const structured = arm.properties || arm.items || arm.anyOf || arm.oneOf;
      if (!structured && arm.description === undefined) return;
      const armPath = structured ? `${path}${armLabel(arm, index, arms.length)}` : path;
      visit(arm, armPath, arm.description !== undefined
        ? { type: `union arm ${index + 1}/${arms.length}: ${typeOf(arm)}`, required: "—" } : undefined);
    });
  }
  visit(schema, "", undefined);
  return rows;
}

function withoutDescriptions(node) {
  if (Array.isArray(node)) return node.map(withoutDescriptions);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) =>
    [key, key === "description" && typeof value === "string" ? "" : withoutDescriptions(value)]));
}

function describedTextLength(node) {
  if (Array.isArray(node)) return node.reduce((sum, item) => sum + describedTextLength(item), 0);
  if (!node || typeof node !== "object") return 0;
  return Object.entries(node).reduce((sum, [key, value]) =>
    sum + (key === "description" && typeof value === "string" ? value.length : describedTextLength(value)), 0);
}

function measure(tool) {
  const description = tool.description.length;
  const fieldDescriptions = describedTextLength(tool.parameters);
  const shape = JSON.stringify(withoutDescriptions(tool.parameters)).length;
  const prompt = (tool.promptSnippet?.length ?? 0) +
    (tool.promptGuidelines ?? []).reduce((sum, rule) => sum + rule.length, 0);
  return { description, fieldDescriptions, shape, prompt, total: description + fieldDescriptions + shape + prompt };
}

const number = (value) => value.toLocaleString("en-US");
const tokens = (chars) => {
  const estimate = chars / charsPerToken;
  return estimate >= 1000 ? `≈ ${(Math.round(estimate / 100) / 10).toFixed(1)}k` : `≈ ${Math.round(estimate / 10) * 10}`;
};

function catalogue() {
  const tools = new Map();
  for (const { role, file, tools: roster } of rosters) {
    for (const tool of roster) {
      const entry = tools.get(tool.name) ?? { tool, roles: [], file, sizes: measure(tool), fields: fields(tool.parameters) };
      entry.roles.push(role);
      tools.set(tool.name, entry);
    }
  }
  return tools;
}

const placement = [
  "Where each piece lands:", "",
  "- **Tool definition.** The `description` and the parameter schema, including every field `description`, are sent with each request as the tool's definition. The schema is counted here as compact JSON; a provider may serialize it slightly differently.",
  "- **Pi system prompt.** The Pi adapter (`packages/spellkave-host/src/pi-tools/`) passes `promptSnippet` and `promptGuidelines` to Pi's `registerTool` unchanged. In `@earendil-works/pi-coding-agent` 1.5.2 (this repository does not depend on Pi; behaviour checked against that version), Pi's default system prompt lists each active tool's snippet as `- <name>: <snippet>` in its `<tools>` section, with line breaks collapsed, and adds each guideline as a bullet in its `<rules>` section, dropping duplicates. Both sections are left out when a custom system prompt replaces Pi's default.",
  "- **Player MCP server.** `@spellkave/player-mcp` sends the snippet and guidelines in the tool's `_meta` under `spellkave/promptSnippet` and `spellkave/promptGuidelines`. Whether a client shows `_meta` to its model depends on the client: unconfirmed.",
  "",
  "The Pi `dm` entry point registers the **AUTHOR** roster, not the DM roster. Pi accepts only the AUTHOR and PLAYER roles; the DM roster below is what other hosts present for the DM role. A host may offer fewer tools than its role roster when the caller's current authority does not cover them.",
];

function legend() {
  return [
    "## Reading this page", "",
    "Sizes are characters (UTF-16 code units). Token figures are estimates at " +
      `${charsPerToken} characters per token, measured from a first DM call where the AUTHOR roster's 194.6k characters cost about 78k input tokens. Treat them as estimates.`, "",
    "- **Description**: the tool's `description`.",
    "- **Field descriptions**: the text of every `description` inside the parameter schema.",
    "- **Schema shape**: the parameter schema as compact JSON with each description emptied: names, types, enums, constraints and punctuation.",
    "- **Snippet + guidelines**: `promptSnippet` and `promptGuidelines`, when present.", "",
    "Text in backticks is shown as code; the model receives the backticks themselves.", "",
    "Field paths use `.` for properties, `[]` for array items, `{*}` or `{pattern}` for map values, and `⟨kind=\"…\"⟩` or `⟨arm n/m⟩` for a union arm with its own fields. Every named field is listed, including fields without a description, so gaps are visible.", "",
    "### History noise", "",
    "The **Noise** column flags text that matches one of these patterns. A match is a hint for review, not a verdict.", "",
    "| Flag | Pattern |", "| --- | --- |",
    ...noisePatterns.map(({ label, pattern }) => `| ${label} | ${code(String(pattern))} |`), "",
  ];
}

function roleSummary(entries) {
  const rows = rosters.map(({ role, file, tools }) => {
    const sizes = tools.map(({ name }) => entries.get(name).sizes);
    const sum = (key) => sizes.reduce((total, size) => total + size[key], 0);
    return `| [${role}](${file}) | ${tools.length} | ${number(sum("total"))} | ${number(sum("description"))} | ${number(sum("fieldDescriptions"))} | ${number(sum("shape"))} | ${number(sum("prompt"))} | ${tokens(sum("total"))} |`;
  });
  return [
    "| Role | Tools | Total | Descriptions | Field descriptions | Schema shape | Snippet + guidelines | Est. tokens |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
  ];
}

function flaggedCount(entry) {
  const texts = [entry.tool.description, entry.tool.promptSnippet, ...(entry.tool.promptGuidelines ?? []),
    ...entry.fields.map(({ node }) => node.description)];
  return texts.filter((text) => noise(text).length).length;
}

function indexPage(entries) {
  const sorted = [...entries.values()].sort((a, b) => b.sizes.total - a.sizes.total || (a.tool.name < b.tool.name ? -1 : 1));
  return [
    "# What the model sees", "",
    generated("the PLAYER, DM and AUTHOR tool contracts in packages/spellkave-tool-contracts/src/roster.ts, rendered by scripts/lib/docs-model-view.mjs"), "",
    "This page shows the text a model is given for each Spellkave tool, verbatim, with its size. Use it to review and rewrite tool documentation tool by tool.", "",
    ...placement, "",
    "## Pages", "",
    ...rosters.map(({ role, file, tools }) => `- [${role} tools](${file}) (${tools.length} tools, in roster order)`), "",
    "## Roles", "",
    ...roleSummary(entries), "",
    "## All tools by size", "",
    "Noise counts the texts (description, snippet, guidelines, field descriptions) with at least one history-noise flag.", "",
    "| Tool | Roles | Total | Est. tokens | Description | Field descriptions | Schema shape | Snippet + guidelines | Noise |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...sorted.map((entry) => {
      const { tool, roles, file, sizes } = entry;
      return `| [${code(tool.name)}](${file}#${tool.name}) | ${roles.join(", ")} | ${number(sizes.total)} | ${tokens(sizes.total)} | ${number(sizes.description)} | ${number(sizes.fieldDescriptions)} | ${number(sizes.shape)} | ${number(sizes.prompt)} | ${flaggedCount(entry) || ""} |`;
    }), "",
    ...legend(),
  ].join("\n");
}

const flags = (text) => noise(text).join(", ");
const flagNote = (text) => noise(text).length ? ` · Noise: ${flags(text)}` : "";

function toolSection(entry) {
  const { tool, roles, sizes, fields: rows } = entry;
  const lines = [
    `## ${tool.name}`, "",
    `Roles: ${roles.join(", ")} · Total ${number(sizes.total)} chars (${tokens(sizes.total)} tokens) · Description ${number(sizes.description)} · Field descriptions ${number(sizes.fieldDescriptions)} · Schema shape ${number(sizes.shape)} · Snippet + guidelines ${number(sizes.prompt)}`, "",
    `**Description** (${number(sizes.description)} chars, tool definition${flagNote(tool.description)})`, "",
    `> ${inline(tool.description, false)}`, "",
  ];
  if (tool.promptSnippet !== undefined) {
    lines.push(`**promptSnippet** (${number(tool.promptSnippet.length)} chars, Pi system prompt \`<tools>\`${flagNote(tool.promptSnippet)})`, "",
      `> ${inline(tool.promptSnippet, false)}`, "");
  }
  if (tool.promptGuidelines?.length) {
    const length = tool.promptGuidelines.reduce((sum, rule) => sum + rule.length, 0);
    lines.push(`**promptGuidelines** (${number(length)} chars, Pi system prompt \`<rules>\`)`, "",
      ...tool.promptGuidelines.map((rule) => `- ${inline(rule, false)}${noise(rule).length ? ` *(noise: ${flags(rule)})*` : ""}`), "");
  }
  if (rows.length) {
    const missing = rows.filter(({ node }) => !node.description).length;
    lines.push(`**Fields** (${rows.length} listed${missing ? `, ${missing} without description` : ""})`, "",
      "| Field | Type | Required | Enum | Chars | Noise | Description |",
      "| --- | --- | --- | --- | ---: | --- | --- |",
      ...rows.map(({ path, type, required, node }) =>
        `| ${code(path)} | ${escapeText(type)} | ${required} | ${enumValues(node).map((value) => code(value)).join(", ")} | ${node.description?.length ?? 0} | ${flags(node.description)} | ${inline(node.description)} |`),
      "");
  } else {
    lines.push("No parameters.", "");
  }
  return lines;
}

function rolePage(entries, { role, tools }) {
  const sizes = tools.map(({ name }) => entries.get(name).sizes);
  const total = sizes.reduce((sum, size) => sum + size.total, 0);
  return [
    `# What the model sees: ${role} tools`, "",
    generated(`the ${role} tool contracts in packages/spellkave-tool-contracts/src/roster.ts, rendered by scripts/lib/docs-model-view.mjs`), "",
    `${tools.length} tools in roster order, ${number(total)} characters in all (${tokens(total)} tokens). [The overview](index.md) explains the columns, where each piece lands, and the history-noise flags, and lists all tools by size.`, "",
    ...tools.flatMap(({ name }) => toolSection(entries.get(name))),
  ].join("\n");
}

/** Generated "what the model sees" pages, keyed by repository path. */
export function modelViewPages() {
  const entries = catalogue();
  return new Map([
    [directory + "index.md", indexPage(entries)],
    ...rosters.map((roster) => [directory + roster.file, rolePage(entries, roster)]),
  ]);
}
