import { readFileSync } from "node:fs";
import { join } from "node:path";
import { trackedPages } from "@spellkave/docs-theme/build";
import { splitFrontMatter } from "../packages/spellkave-author-tools/src/docs-front-matter.ts";
import { pathSections } from "../scripts/lib/docs-sidebar.mjs";

// Site-only rules never change the packaged sk docs corpus or its narrower vocabulary.
export function siteGroup(source) {
  const section = pathSections.find(({ prefixes }) => prefixes.some((prefix) => source.startsWith(prefix)));
  return section?.text ?? (source.startsWith("docs/reference/") ? "Reference"
    : source.startsWith("docs/maintainers/") ? "Maintainers"
    : source.startsWith("docs/cli/") ? "CLI"
    : source.startsWith("docs/sdk/") ? "SDK"
    : source.startsWith("docs/authoring/") ? "World authoring"
    : source.startsWith("packages/") ? "Packages" : "SDK docs");
}

// These sources have other readers (npm, agents and skill loaders). Keep their
// bytes intact; declare the docs contract here, beside the site's group rules.
const external = {
  "AGENTS.md": ["Working in sk-sdk", "Build and CLI instructions for agents working in this repository.", "guide", ["agent"]],
  "packages/spellkave-cli/skill/SKILL.md": ["Spellkave CLI discovery", "Discover version-matched installed CLI documentation.", "skill", ["agent"]],
  "packages/spellkave-agent-observability/README.md": ["@spellkave/agent-observability", "Record agent run events and inspect host memory and metrics."],
  "packages/spellkave-author-tools/README.md": ["@spellkave/author-tools", "Compose authoring tools with explicit host capabilities and manifest inputs."],
  "packages/spellkave-cli-plugin/README.md": ["@spellkave/cli-plugin", "Define command groups and typed operations for CLI plugins."],
  "packages/spellkave-cli/README.md": ["sk — the registry-driven Spellkave CLI", "Install the CLI and discover authoring and player commands."],
  "packages/spellkave-docs-theme/README.md": ["@spellkave/docs-theme", "Configure shared VitePress chrome, corpus artifacts and documentation status."],
  "packages/spellkave-host/README.md": ["@spellkave/host", "Open authenticated world bindings and compose tool host adapters."],
  "packages/spellkave-host/src/pi-tools/README.md": ["Caller tools for Pi", "Bind caller-scoped author and player tools to isolated Pi sessions."],
  "packages/spellkave-live-test-kit/README.md": ["@spellkave/live-test-kit", "Build prefixed test scenes and compare world state around client actions."],
  "packages/spellkave-player-mcp/README.md": ["@spellkave/player-mcp", "Run the hosted player MCP gateway with OAuth and world map endpoints.", "overview", ["developer", "operator"], "origin"],
  "packages/spellkave-player-mcp/static/fonts/README.md": ["Self-hosted MapLibre glyph PBFs", "Describe vendored glyph ranges and the gateway font-serving contract."],
  "packages/spellkave-scenario-kit/README.md": ["@spellkave/scenario-kit", "Generate package documentation and evidence from black-box behaviour suites.", "overview", ["developer"], "origin"],
  "packages/spellkave-tool-contracts/README.md": ["@spellkave/tool-contracts", "Read canonical tool schemas, admission metadata and string length constraints."],
  "packages/spellkave-world-client/README.md": ["@spellkave/world-client", "Use host-neutral snapshot readers and typed actor reducers."],
  "packages/spellkave-world-client/src/__tests__/fixtures/README.md": ["Kernel schema fixtures", "Describe frozen schema encodings and their capture provenance.", "record", ["maintainer"], "historical"],
  "packages/spellkave-world-manifest/README.md": ["@spellkave/world-manifest", "Render typed world-manifest rows into TOML bundles."],
  "packages/spellkave-world-map/README.md": ["@spellkave/world-map", "Export and render place graphs as OSM geometry, vector tiles and SVG."],
  "packages/spellkave-world-model/README.md": ["@spellkave/world-model", "Use shared world event types, place geometry and environment resolution."],
};

const kinds = new Set("overview tutorial guide recipe pattern repair concept reference changelog language behaviour decision skill record content status".split(" "));
const audiences = new Set("player author developer operator maintainer owner agent".split(" "));
const qualities = new Set("tested origin unverified historical planned".split(" "));

/** Parse the site's broader contract without widening the installed tool corpus. */
export function siteFrontMatter(text, source) {
  const fields = splitFrontMatter(text, source)?.fields;
  if (!fields) return {};
  const meta = Object.fromEntries([...fields].filter(([key]) => ["title", "summary", "kind", "audience", "quality", "tags", "updated"].includes(key)));
  if (typeof meta.audience === "string") meta.audience = [meta.audience];
  if (meta.kind !== undefined && !kinds.has(meta.kind)) throw new Error(`${source}: invalid site kind ${meta.kind}`);
  if (meta.audience !== undefined && (!Array.isArray(meta.audience) || !meta.audience.every((value) => audiences.has(value)))) throw new Error(`${source}: invalid site audience`);
  if (meta.quality !== undefined && !qualities.has(meta.quality)) throw new Error(`${source}: invalid site quality ${meta.quality}`);
  if (meta.tags !== undefined && !Array.isArray(meta.tags)) throw new Error(`${source}: site tags must be a list`);
  return meta;
}

/** Build metadata for all repository pages, leaving incomplete upstream pages visible. */
export function siteMetadata(root, served, additional = []) {
  const bySource = new Map(served.map((doc) => [doc.source_path, doc]));
  return Object.fromEntries(trackedPages(root, additional).filter((source) => source !== "status.md").map((source) => {
    const text = readFileSync(join(root, source), "utf8");
    const title = text.match(/^#\s+(.+)$/m)?.[1]?.replaceAll("`", "") ?? source;
    let meta;
    if (external[source]) {
      const [title, summary, kind = "overview", audience = ["developer"], quality = "unverified"] = external[source];
      meta = { title, summary, kind, audience, quality, tags: [source === "AGENTS.md" ? "maintenance" : "sdk"] };
    } else if (source.startsWith("docs/reference/")) {
      // All of this tree is owned and drift-checked by docs:generate.
      meta = { title, summary: `Generated SDK reference: ${title}.`, kind: "reference", audience: ["developer"], quality: "origin", tags: ["api"], generated: true };
    } else if (source === "packages/spellkave-author-tools/docs/authority-surface-matrix.md") {
      meta = { title, summary: "Generated tool capability and host-surface policy matrix.", kind: "reference", audience: ["developer"], quality: "origin", tags: ["tools", "authority"], generated: true };
    } else if (/^packages\/spellkave-player-mcp\/docs\/(?:identity-)?(?:guide|scenarios)\.md$/.test(source)) {
      meta = { title, summary: `Generated behaviour run: ${title}.`, kind: "behaviour", audience: ["developer", "operator"], quality: "origin", tags: ["mcp", "evidence"], generated: true };
    } else if (/^packages\/spellkave-cli\/docs\/doors-(?:guide|scenarios)\.md$/.test(source)) {
      meta = { title, summary: "Archived door behaviour run from 2026-10-19; commands may be retired.", kind: "record", audience: ["maintainer"], quality: "historical", tags: ["cli", "evidence"], generated: true };
    } else {
      // No fallback core for pinned package pages: missing metadata belongs to
      // their publisher, rather than a local claim about the package's quality.
      meta = siteFrontMatter(text, source);
    }
    return [source, { ...meta, ...bySource.get(source), group: siteGroup(source) }];
  }));
}
