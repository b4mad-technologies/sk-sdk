// What a model is given for each Spellkave tool: the tool description with
// its example calls, the parameter schema with its field descriptions, and the
// optional prompt snippet and guidelines. Rendered from the canonical role rosters so that
// tool documentation can be reviewed and rewritten tool by tool.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TOOL_CONTRACTS, TOOL_GROUPS, toolContractsForGroups } from "../../packages/spellkave-tool-contracts/src/metadata.ts";
import {
  AUTHOR_TOOL_CONTRACTS, DM_TOOL_CONTRACTS, PLAYER_TOOL_CONTRACTS,
} from "../../packages/spellkave-tool-contracts/src/roster.ts";
import {
  HISTORY_MARKER_PATTERNS, TOOL_TEXT_CEILINGS_FILE, TOOL_TEXT_EXCEPTIONS_FILE, TOOL_TEXT_LIMITS, TOOL_TEXT_LOWER_CEILINGS_FLAG,
  TOOL_TEXT_RULES, TOOL_TEXT_UPDATE_COMMAND, toolTextFields, toolTextFindings, toolTextSize,
} from "../../packages/spellkave-tool-contracts/src/tool-text-rules.ts";
import {
  TOOL_EXAMPLE_MAX_CHARS, TOOL_EXAMPLES_MAX, renderToolExamples,
} from "../../packages/spellkave-tool-contracts/src/tool-examples.ts";
import { TOOL_LOADER } from "../../packages/spellkave-tool-contracts/src/tool-loading.ts";
import { generated } from "./docs-reference.mjs";
import { toolSourceFiles } from "./docs-source-lines.mjs";

const directory = "docs/reference/model-view/";
const root = fileURLToPath(new URL("../../", import.meta.url));
// From a model-view page back to the repository root.
const toRoot = "../../../";
const rosters = [
  { role: "PLAYER", file: "player.md", tools: PLAYER_TOOL_CONTRACTS },
  { role: "DM", file: "dm.md", tools: DM_TOOL_CONTRACTS },
  { role: "AUTHOR", file: "author.md", tools: AUTHOR_TOOL_CONTRACTS },
];
// Measured: the AUTHOR roster (194.6k characters) cost about 78k input tokens
// on a first DM call. Token figures on the generated pages are estimates.
const charsPerToken = 2.5;

const rulesPage = "../../maintainers/tool-descriptions.md";

// Open findings of the tool-text rules, as the gate test computes them.
// Details are shown where they add something to the rule name.
const withDetail = new Set(["history-marker", "too-long", "too-short"]);
const findingText = (findings) => findings
  .map(({ rule, detail }) => withDetail.has(rule) ? `${rule}: ${detail}` : rule).join("; ");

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

// Rows of the field table: every named field, plus the root, array items and
// union arms that carry their own description (see toolTextFields).
function fields(schema) {
  return toolTextFields(schema).map((row) => ({
    ...row,
    path: row.kind === "parameters" ? "(parameters)" : row.path,
    type: row.arm ? `union arm ${row.arm.index + 1}/${row.arm.count}: ${typeOf(row.node)}` : typeOf(row.node),
  }));
}

const number = (value) => value.toLocaleString("en-US");
const tokens = (chars) => {
  const estimate = chars / charsPerToken;
  return estimate >= 1000 ? `≈ ${(Math.round(estimate / 100) / 10).toFixed(1)}k` : `≈ ${Math.round(estimate / 10) * 10}`;
};

function catalogue() {
  const tools = new Map();
  const sources = toolSourceFiles(root, [...new Set(rosters.flatMap(({ tools: roster }) => roster.map(({ name }) => name)))]);
  for (const { role, file, tools: roster } of rosters) {
    for (const tool of roster) {
      const entry = tools.get(tool.name) ??
        { tool, roles: [], file, source: sources.get(tool.name), sizes: toolTextSize(tool), fields: fields(tool.parameters), findings: toolTextFindings(tool) };
      entry.roles.push(role);
      tools.set(tool.name, entry);
    }
  }
  return tools;
}

const placement = [
  "Where each piece lands:", "",
  "- **Tool definition.** The `description` and the parameter schema, including every field `description`, are sent with each request as the tool's definition. The schema is counted here as compact JSON; a provider may serialize it slightly differently.",
  "- **Examples.** A tool's example calls are appended to its description as an `Examples:` block, one line per call description and one line of compact JSON arguments (`modelToolDescription` in `packages/spellkave-tool-contracts/src/tool-examples.ts`). The Pi adapter and the player MCP server send that text as the tool description; the stored `description` stays prose. `sk help` shows the same calls as `sk` commands instead.",
  "- **Pi system prompt.** The Pi adapter (`packages/spellkave-host/src/pi-tools/`) passes `promptSnippet` and `promptGuidelines` to Pi's `registerTool` unchanged. The role extensions set a short Spellkave DM/world-author or player preamble through `before_agent_start` by mutating `systemPromptOptions` (checked against `@earendil-works/pi-coding-agent` 1.9; this repository does not depend on Pi). A custom preamble drops Pi's default tools, rules and docs sections, so the extension supplies its own `<tools>` list of active names and snippets and `<rules>` bullets from active tool guidelines, dropping duplicates. It omits Pi's documentation block.",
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
    "- **Snippet + guidelines**: `promptSnippet` and `promptGuidelines`, when present.",
    `- **Examples**: the \`Examples:\` block appended to the description, when the tool has example calls (at most ${TOOL_EXAMPLES_MAX} per tool, each at most ${number(TOOL_EXAMPLE_MAX_CHARS)} characters rendered).`, "",
    "Text in backticks is shown as code; the model receives the backticks themselves.", "",
    "Field paths use `.` for properties, `[]` for array items, `{*}` or `{pattern}` for map values, and `⟨kind=\"…\"⟩` or `⟨arm n/m⟩` for a union arm with its own fields. Every named field is listed, including fields without a description, so gaps are visible.", "",
    "### Findings", "",
    `Findings are the open violations of the [tool-text rules](${rulesPage}). Each one is listed in \`${TOOL_TEXT_EXCEPTIONS_FILE}\`; a test fails on any finding missing from that list and on any listed finding that no longer occurs, so the list only shrinks.`, "",
    "| Rule | Column | Finds |", "| --- | --- | --- |",
    "| `missing-description` | Missing | a tool, named field or example without a description |",
    "| `history-marker` | History | development history in model-visible text, by the patterns below |",
    "| `guideline-names-tool` | Guideline | a prompt guideline that does not contain its tool's name |",
    `| \`too-long\` | Long | a field description over ${number(TOOL_TEXT_LIMITS.fieldDescriptionMaxChars)}, a tool description over ${number(TOOL_TEXT_LIMITS.toolDescriptionMaxChars)} or a rendered example over ${number(TOOL_EXAMPLE_MAX_CHARS)} characters |`,
    `| \`too-short\` | Short | a tool description under ${TOOL_TEXT_LIMITS.toolDescriptionMinSentences} sentences or ${TOOL_TEXT_LIMITS.toolDescriptionMinChars} characters |`, "",
    "History markers:", "",
    "| Marker | Pattern |", "| --- | --- |",
    ...HISTORY_MARKER_PATTERNS.map(({ label, pattern }) => `| ${label} | ${code(String(pattern))} |`), "",
  ];
}

const ruleColumns = ["Missing", "History", "Guideline", "Long", "Short"];
const ruleCounts = (findings) => TOOL_TEXT_RULES.map((rule) => findings.filter((finding) => finding.rule === rule).length);
const countCells = (findings) => ruleCounts(findings).map((count) => count || "").join(" | ");
const ceilings = JSON.parse(readFileSync(new URL(`../../${TOOL_TEXT_CEILINGS_FILE}`, import.meta.url), "utf8"));

function roleSummary(entries) {
  const rows = rosters.map(({ role, file, tools }) => {
    const sizes = tools.map(({ name }) => entries.get(name).sizes);
    const sum = (key) => sizes.reduce((total, size) => total + size[key], 0);
    const findings = tools.reduce((total, { name }) => total + entries.get(name).findings.length, 0);
    return `| [${role}](${file}) | ${tools.length} | ${number(sum("total"))} | ${number(ceilings[role])} | ${number(sum("description"))} | ${number(sum("fieldDescriptions"))} | ${number(sum("shape"))} | ${number(sum("prompt"))} | ${number(sum("examples"))} | ${tokens(sum("total"))} | ${findings} |`;
  });
  return [
    "| Role | Tools | Total | Ceiling | Descriptions | Field descriptions | Schema shape | Snippet + guidelines | Examples | Est. tokens | Findings |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
  ];
}

// AUTHOR tool groups: what "core only" and "core plus one group" cost, and the
// first request of an on-demand session: core plus the loader tool.
function groupSummary(entries) {
  const size = (tools) => tools.reduce((total, { name }) => total + entries.get(name).sizes.total, 0);
  const core = size(toolContractsForGroups("AUTHOR", ["core"]));
  const loader = toolTextSize({ ...TOOL_LOADER, roles: ["AUTHOR"] }).total;
  const all = size(AUTHOR_TOOL_CONTRACTS);
  const rows = TOOL_GROUPS.map(({ id, purpose }) => {
    const tools = toolContractsForGroups("AUTHOR", [id]);
    const own = size(tools);
    const withCore = id === "core" ? own : core + own;
    return `| \`${id}\` | ${inline(purpose)} | ${tools.length} | ${number(own)} | ${number(withCore)} | ${tokens(withCore)} |`;
  });
  return [
    "Every AUTHOR tool declares one `group` in its contract (`TOOL_GROUPS` in `packages/spellkave-tool-contracts/src/contract-data.ts`). The last two columns show what a roster of `core` plus that group totals.", "",
    "| Group | Purpose | Tools | Characters | With core | Est. tokens with core |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
    ...rows, "",
    "### On-demand tool loading", "",
    "`sk agent dm` defaults to `on-demand`: core AUTHOR tools plus the loader. The direct Pi DM extension and local stdio MCP server default to the full authorized roster and can opt into `on-demand` tool loading (`packages/spellkave-tool-contracts/src/tool-loading.ts`). In that mode, an AUTHOR session starts with `core` plus the loader tool `" + TOOL_LOADER.name + "`, which adds the other groups when the model asks for them. The loader's text is fixed for the session. The hosted MCP gateway always offers the whole roster.", "",
    "| First request | Tools | Characters | Est. tokens |",
    "| --- | ---: | ---: | ---: |",
    `| \`all\`: whole AUTHOR roster | ${AUTHOR_TOOL_CONTRACTS.length} | ${number(all)} | ${tokens(all)} |`,
    `| \`on-demand\`: \`core\` plus the loader | ${toolContractsForGroups("AUTHOR", ["core"]).length + 1} | ${number(core + loader)} | ${tokens(core + loader)} |`,
    `| the loader alone | 1 | ${number(loader)} | ${tokens(loader)} |`,
  ];
}

// Findings per roster and rule. Tools outside every roster are checked too
// but have no page, so their findings are listed here.
function findingSummary(entries) {
  const unrostered = TOOL_CONTRACTS.filter(({ name }) => !entries.has(name));
  const outside = unrostered.flatMap(toolTextFindings);
  const all = TOOL_CONTRACTS.flatMap(toolTextFindings);
  const row = (label, findings) => `| ${label} | ${ruleCounts(findings).join(" | ")} | ${findings.length} |`;
  return [
    "| Roster | " + ruleColumns.join(" | ") + " | All |",
    "| --- |" + " ---: |".repeat(ruleColumns.length + 1),
    ...rosters.map(({ role, file, tools }) => row(`[${role}](${file})`, tools.flatMap(({ name }) => entries.get(name).findings))),
    row("In no roster", outside),
    row("**All tools**", all), "",
    `Tools in no roster: ${unrostered.map(({ name }) => code(name, false)).join(", ") || "none"}.`,
    ...(outside.length ? ["", ...outside.map((finding) => `- ${code(finding.tool, false)} ${code(finding.location, false)}: ${inline(findingText([finding]), false)}`)] : []),
  ];
}

function examplesSummary(sorted) {
  const withExamples = sorted.filter(({ tool }) => tool.examples?.length);
  if (!withExamples.length) return ["No tool has example calls yet."];
  return [
    `${withExamples.length} of ${sorted.length} tools carry example calls; complex tools get at most ${TOOL_EXAMPLES_MAX}.`, "",
    "| Tool | Roles | Examples | Chars |", "| --- | --- | ---: | ---: |",
    ...withExamples.map(({ tool, roles, file, sizes }) =>
      `| [${code(tool.name)}](${file}#${tool.name}) | ${roles.join(", ")} | ${tool.examples.length} | ${number(sizes.examples)} |`),
  ];
}

function indexPage(entries) {
  const sorted = [...entries.values()].sort((a, b) => b.sizes.total - a.sizes.total || (a.tool.name < b.tool.name ? -1 : 1));
  return [
    "# What the model sees", "",
    generated("the PLAYER, DM and AUTHOR tool contracts in packages/spellkave-tool-contracts/src/roster.ts, rendered by scripts/lib/docs-model-view.mjs"), "",
    "This page shows the text a model is given for each Spellkave tool, verbatim, with its size and its open findings. Use it to review and rewrite tool documentation tool by tool.", "",
    ...placement, "",
    "## Pages", "",
    ...rosters.map(({ role, file, tools }) => `- [${role} tools](${file}) (${tools.length} tools, in roster order)`), "",
    "## Roles", "",
    `Ceiling is the most characters the roster may total; it is stored in \`${TOOL_TEXT_CEILINGS_FILE}\`, lowered only by \`${TOOL_TEXT_UPDATE_COMMAND} ${TOOL_TEXT_LOWER_CEILINGS_FLAG}\` and raised only by a reviewed hand edit.`, "",
    ...roleSummary(entries), "",
    "## AUTHOR tool groups", "",
    ...groupSummary(entries), "",
    "## Open findings", "",
    `The [tool-text rules](${rulesPage}) explain each rule. Fix a finding in the text, then remove its line with \`${TOOL_TEXT_UPDATE_COMMAND}\`.`, "",
    ...findingSummary(entries), "",
    "## Tools with examples", "",
    ...examplesSummary(sorted), "",
    "## All tools by size", "",
    "The last five columns count open findings per rule (see [Findings](#findings)).", "",
    "| Tool | Roles | Total | Est. tokens | Description | Field descriptions | Schema shape | Snippet + guidelines | Examples | " + ruleColumns.join(" | ") + " |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |" + " ---: |".repeat(ruleColumns.length),
    ...sorted.map((entry) => {
      const { tool, roles, file, sizes, findings } = entry;
      return `| [${code(tool.name)}](${file}#${tool.name}) | ${roles.join(", ")} | ${number(sizes.total)} | ${tokens(sizes.total)} | ${number(sizes.description)} | ${number(sizes.fieldDescriptions)} | ${number(sizes.shape)} | ${number(sizes.prompt)} | ${sizes.examples ? number(sizes.examples) : ""} | ${countCells(findings)} |`;
    }), "",
    ...legend(),
  ].join("\n");
}

function toolSection(entry) {
  const { tool, roles, source, sizes, fields: rows, findings } = entry;
  const at = (location) => findings.filter((finding) => finding.location === location);
  const note = (location) => at(location).length ? ` · Findings: ${inline(findingText(at(location)), false)}` : "";
  const summary = TOOL_TEXT_RULES.map((rule, index) => [rule, ruleCounts(findings)[index]])
    .filter(([, count]) => count).map(([rule, count]) => `${rule} ${count}`).join(", ");
  const lines = [
    `## ${tool.name}`, "",
    // The preview adds the declaration line; committed Markdown stays line-free.
    `[Source](${toRoot}${source})`, "",
    `Roles: ${roles.join(", ")} · Total ${number(sizes.total)} chars (${tokens(sizes.total)} tokens) · Description ${number(sizes.description)} · Field descriptions ${number(sizes.fieldDescriptions)} · Schema shape ${number(sizes.shape)} · Snippet + guidelines ${number(sizes.prompt)}${sizes.examples ? ` · Examples ${number(sizes.examples)}` : ""}`, "",
    `Open findings: ${summary || "none"}`, "",
    `**Description** (${number(sizes.description)} chars, tool definition${note("description")})`, "",
    `> ${inline(tool.description, false)}`, "",
  ];
  if (tool.examples?.length) {
    const found = tool.examples.flatMap((_, index) => at(`examples[${index}]`));
    lines.push(`**Examples** (${number(renderToolExamples(tool.examples).length)} chars, appended to the description${found.length ? ` · Findings: ${inline(findingText(found), false)}` : ""})`, "",
      "```text", renderToolExamples(tool.examples).trimStart(), "```", "");
  }
  if (tool.promptSnippet !== undefined) {
    lines.push(`**promptSnippet** (${number(tool.promptSnippet.length)} chars, Pi system prompt \`<tools>\`${note("promptSnippet")})`, "",
      `> ${inline(tool.promptSnippet, false)}`, "");
  }
  if (tool.promptGuidelines?.length) {
    const length = tool.promptGuidelines.reduce((sum, rule) => sum + rule.length, 0);
    lines.push(`**promptGuidelines** (${number(length)} chars, Pi system prompt \`<rules>\`)`, "",
      ...tool.promptGuidelines.map((rule, index) => {
        const found = at(`promptGuidelines[${index}]`);
        return `- ${inline(rule, false)}${found.length ? ` *(findings: ${inline(findingText(found), false)})*` : ""}`;
      }), "");
  }
  if (rows.length) {
    const missing = rows.filter(({ node }) => !node.description).length;
    lines.push(`**Fields** (${rows.length} listed${missing ? `, ${missing} without description` : ""})`, "",
      "| Field | Type | Required | Enum | Chars | Findings | Description |",
      "| --- | --- | --- | --- | ---: | --- | --- |",
      ...rows.map(({ path, location, type, required, node }) =>
        `| ${code(path)} | ${escapeText(type)} | ${required} | ${enumValues(node).map((value) => code(value)).join(", ")} | ${node.description?.length ?? 0} | ${inline(findingText(at(location)))} | ${inline(node.description)} |`),
      "");
  } else {
    lines.push("No parameters.", "");
  }
  // Findings in text this page does not show, such as CLI example descriptions.
  const shown = new Set(["description", "promptSnippet", ...(tool.promptGuidelines ?? []).map((_, index) => `promptGuidelines[${index}]`),
    ...(tool.examples ?? []).map((_, index) => `examples[${index}]`),
    ...rows.map(({ location }) => location)]);
  const other = findings.filter(({ location }) => !shown.has(location));
  if (other.length) {
    lines.push("**Other findings**", "", ...other.map((finding) => `- ${code(finding.location, false)}: ${inline(findingText([finding]), false)}`), "");
  }
  return lines;
}

function rolePage(entries, { role, tools }) {
  const sizes = tools.map(({ name }) => entries.get(name).sizes);
  const total = sizes.reduce((sum, size) => sum + size.total, 0);
  const findings = tools.reduce((sum, { name }) => sum + entries.get(name).findings.length, 0);
  return [
    `# What the model sees: ${role} tools`, "",
    generated(`the ${role} tool contracts in packages/spellkave-tool-contracts/src/roster.ts, rendered by scripts/lib/docs-model-view.mjs`), "",
    `${tools.length} tools in roster order, ${number(total)} characters in all (${tokens(total)} tokens; ceiling ${number(ceilings[role])}), ${findings} open findings. [The overview](index.md) explains the columns, where each piece lands, and the [tool-text rules](${rulesPage}) behind the findings, and lists all tools by size.`, "",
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
