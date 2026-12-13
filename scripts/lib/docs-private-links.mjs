import { readFileSync } from "node:fs";
import { join } from "node:path";
import { trackedPages } from "@spellkave/docs-theme/build";

// Frozen decision records preserve their original references. No directory-wide
// exception: a new record or guide must use publicly reachable references.
export const frozenPrivateLinkRecords = new Set([
  "adr/0015-creation-inspection-primitives-per-table.md",
  "adr/0072-one-authoring-engine-library-owns-composition.md",
  "adr/0074-agent-runtime-and-agent-observability.md",
  "adr/0083-push-based-context-staged-rollout.md",
  "adr/0111-gateway-trust-boundary.md",
  "adr/0123-osm-projection-of-the-place-graph.md",
  "adr/0125-tool-package-graph-migration-contract.md",
  "adr/0144-sk-command-structure.md",
  "adr/0152-portable-persona-guidance.md",
  "adr/0158-live-tests-own-time-and-waits.md",
]);

const privateRepositories = new Set([
  "b4mad-technologies/sk-server",
  "b4mad-technologies/sk-meta",
  "b4mad-technologies/sk-npc-host",
  "b4mad-technologies/sk-operations",
  "b4arena/spellkave",
]);

function privateRepository(href) {
  let url;
  try { url = new URL(href, "https://sdk.docs.spellkave.com/"); }
  catch { return; }
  if (!["https:", "http:"].includes(url.protocol)) return;
  const host = url.hostname.toLowerCase();
  if (!["github.com", "www.github.com", "raw.githubusercontent.com", "api.github.com"].includes(host)) return;
  let path;
  try { path = decodeURIComponent(url.pathname).toLowerCase().split("/").filter(Boolean); }
  catch { return; }
  if (host === "api.github.com") {
    if (path.shift() !== "repos") return;
  }
  const repository = `${path[0]}/${path[1]?.replace(/\.git$/, "")}`;
  return privateRepositories.has(repository) ? repository : undefined;
}

/** Inspect actual Markdown/HTML link targets; quoted code is not a hyperlink. */
export function privateLinkDefects(root, markdown) {
  const defects = [];
  // Pinned package pages and local Markdown are outside the tracked inventory.
  for (const file of trackedPages(root)) {
    if (frozenPrivateLinkRecords.has(file)) continue;
    const text = readFileSync(join(root, file), "utf8");
    const report = (href, line) => {
      const repository = privateRepository(href);
      if (repository) defects.push(`${file}:${line}: link to private repository ${repository}: ${href}`);
    };
    function inspect(token, line = 1) {
      line = (token.map?.[0] ?? line - 1) + 1;
      if (token.type === "link_open") report(token.attrGet("href"), line);
      if (token.type === "image") report(token.attrGet("src"), line);
      if (token.type === "html_inline" || token.type === "html_block") {
        const html = token.content.replace(/<!--[\s\S]*?-->/g, "");
        for (const [tag] of html.matchAll(/<[a-z][\w:-]*\b[^>]*>/gi)) {
          for (const match of tag.matchAll(/\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi)) {
            report(markdown.utils.unescapeAll(match[1] ?? match[2] ?? match[3]), line);
          }
        }
      }
      for (const child of token.children ?? []) inspect(child, line);
    }
    for (const token of markdown.parse(text, { relativePath: file, path: join(root, file) })) inspect(token);
  }
  return defects;
}
