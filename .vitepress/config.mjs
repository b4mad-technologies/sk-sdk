import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withMermaid } from "vitepress-plugin-mermaid";
import { createDeclarationLineLookup, sourceLineLinks } from "../scripts/lib/docs-source-lines.mjs";
import { checkDate, tutorialHistory } from "../scripts/lib/docs-page-evidence.mjs";
import { createPageEvidenceBridge } from "../scripts/lib/docs-page-evidence-inventory.mjs";
import { generatedEvidence, revisionSnapshot } from "../scripts/lib/docs-generated-evidence.mjs";
import { sourceDate } from "../scripts/lib/docs-source-date.mjs";
import { createProvenanceNote } from "../scripts/lib/docs-provenance.mjs";
import { documentationSidebars } from "../scripts/lib/docs-sidebar.mjs";
import { githubSlug, localLink, markdownPages, serverDocsPrefix } from "../scripts/lib/docs-links.mjs";

import { pinnedMarkdown, unpublishedMarkdown, assertPublishedPage } from "../scripts/lib/docs-site-inventory.mjs";
import { publicationBanners } from "../scripts/lib/docs-publication.mjs";
import { buildInfo, readGit, createCorpus, docsConfig } from "@spellkave/docs-theme/build";

const root = fileURLToPath(new URL("../", import.meta.url));
// The served corpus imports workspace packages as TypeScript; the config
// loader runs them natively, so read publication facts through tsx.
const { served: authoringDocs, metadata: sitePageMetadata } = JSON.parse(execFileSync(process.execPath, [
  "--import", "tsx", "--input-type=module", "-e",
  `import { sdkCorpusMetadata } from "./.vitepress/corpus-metadata.mjs";
   import { siteMetadata } from "./.vitepress/site-metadata.mjs";
   import { pinnedMarkdown } from "./scripts/lib/docs-site-inventory.mjs";
   const root = process.cwd();
   const served = sdkCorpusMetadata(root);
   console.log(JSON.stringify({ served, metadata: siteMetadata(root, served, pinnedMarkdown(root)) }));`,
], { cwd: root, encoding: "utf8" }));
const unverifiedSources = new Set(authoringDocs.filter((doc) => doc.publication?.content_status === "unverified").map((doc) => doc.source_path));

// The repo is the source directory so links between packages keep their paths.
const pages = markdownPages(root);
const repository = "https://github.com/b4mad-technologies/sk-sdk";
const build = buildInfo(root);
const revision = build.revision || "HEAD";

// One inventory of the preview commit also distinguishes source files from directories.
const sourceKinds = new Map(readGit(root, ["ls-tree", "-r", "-t", "--full-tree", revision])
  .split("\n").filter(Boolean).map((line) => {
    const [metadata, path] = line.split("\t");
    return [path, metadata.split(" ")[1]];
  }));
const note = createProvenanceNote(repository, revision, sourceKinds);
const declarationLine = createDeclarationLineLookup((file) => sourceKinds.get(file) === "blob"
  ? readGit(root, ["show", `${revision}:${file}`])
  : undefined);

const startPage = "docs/README.md";
function readmeRoute(file) {
  if (file === startPage) return "index.md";
  if (file === "README.md") return "repository.md";
  const index = file.replace(/(^|\/)README\.md$/, "$1index.md");
  // The world-author corpus has both an onramp README and its own index.
  return pages.has(index) ? file : index;
}
const readmeSources = new Map([...pages].filter((file) => file.endsWith("README.md"))
  .map((file) => [readmeRoute(file), file]));

function repositoryLinks(markdown) {
  const link = markdown.renderer.rules.link_open;
  markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const href = tokens[index].attrGet("href");
    if (href) {
      const from = readmeSources.get(env.relativePath) ?? env.relativePath;
      const target = localLink(root, pages, from, href);
      if (target?.page) {
        const { page, fragment, suffix } = target;
        const path = readmeRoute(page);
        const url = /^L\d+(?:-L\d+)?$/.test(fragment)
          ? repository + "/blob/" + revision + "/" + encodeURI(page)
          : "/" + encodeURI(path);
        if (!href.startsWith("#") || url.startsWith("https:")) tokens[index].attrSet("href", url + suffix);
      } else if (target?.file?.startsWith(serverDocsPrefix) && !target.directory) {
        // Files copied from server packages are ignored by git: the viewer
        // serves them itself (copied into the build at buildEnd).
        tokens[index].attrSet("href", "/" + encodeURI(target.file) + target.suffix);
      } else if (target?.file) {
        // GitHub serves repository files and directories such as TOML examples
        // and source listings that have no page in the viewer.
        const kind = target.directory ? "tree" : "blob";
        tokens[index].attrSet("href", repository + "/" + kind + "/" + revision + "/" + encodeURI(target.file) + target.suffix);
      }
    }
    return link(tokens, index, options, env, self);
  };
}

// Show where the text of a page is written. A generated page names its
// sources in an HTML comment that a reader does not see; the viewer prints
// it. A page without that comment is written by hand.
const banner = /^<!-- Generated by (.+?)(?:[.;] Do not edit(?: by hand)?\..*)? -->\s*$/i;
const generatedLead = /^Generated by /;

function provenance(markdown) {
  markdown.core.ruler.push("provenance", (state) => {
    if (!state.env.relativePath) return;
    const source = readmeSources.get(state.env.relativePath) ?? state.env.relativePath;
    const page = pageBySource.get(source);
    const hasHistory = page && (page.generated || page.kind === "tutorial" || page.kind === "guide");
    let generated = false;
    for (const token of state.tokens) {
      const match = token.type === "html_block" && banner.exec(token.content);
      if (!match) continue;
      generated = true;
      token.content = hasHistory ? "" : note(`Generated by ${match[1]}. Edit the sources.`);
    }
    // Some generators put their provenance in a visible paragraph.
    generated ||= state.tokens.some((token) => token.type === "inline" && generatedLead.test(token.content));
    const heading = state.tokens.findIndex((token) => token.type === "heading_close");
    const evidence = evidenceForPage(source, { checked, checkedAt: checks?.["Checked (UTC)"],
      tracked: sourceKinds.get(source) === "blob", runs: runs.get(source),
      generated: generatedEvidence({ root, page: pageBySource.get(source), checks, build, snapshot, tracked: sourceKinds.get(source) === "blob" }), sourceKinds });
    if (evidence) {
      const row = new state.Token("html_block", "", 0);
      row.content = evidence;
      state.tokens.splice(heading + 1, 0, row);
    }
    if (!generated && !evidence && heading !== -1) {
      const token = new state.Token("html_block", "", 0);
      const file = readmeSources.get(state.env.relativePath) ?? state.env.relativePath;
      token.content = note(`Written by hand in ${file}`);
      state.tokens.splice(heading + 1, 0, token);
    }
  });
}

// Keep Markdown indexes authoritative for grouping and generated API order.
const sidebars = documentationSidebars(root, pages, (file) =>
  "/" + readmeRoute(file).replace(/\.md$/, "").replace(/(^|\/)index$/, "$1"));

// The same per-path date as the SDK corpus and the page-history check; a
// shallow checkout gives none, because its boundary commit is no last edit.
for (const [source, meta] of Object.entries(sitePageMetadata)) {
  if (!meta.updated && (meta.generated || meta.kind === "guide" || meta.kind === "tutorial")
      && sourceKinds.get(source) === "blob") meta.updated = sourceDate(root, source);
}
const snapshot = revisionSnapshot(root);
const corpus = createCorpus({
  root, site: "sdk", repository, build, additional: pinnedMarkdown(root),
  metadata: sitePageMetadata,
  route: (source) => "/" + readmeRoute(source).replace(/\.md$/, "").replace(/(^|\/)index$/, "$1"),
});
const lastTag = readGit(root, ["describe", "--tags", "--abbrev=0"]);
const units = Object.fromEntries(readGit(root, ["ls-files", "--", "packages/*/package.json"]).split("\n").filter(Boolean).map((file) => {
  const pkg = JSON.parse(readFileSync(join(root, file), "utf8"));
  return [pkg.name, pkg.version];
}));
const checksPath = join(root, ".vitepress/cache/docs-check.json");
const checks = existsSync(checksPath) ? JSON.parse(readFileSync(checksPath, "utf8")) : undefined;
const checked = checkDate(checks, build);
const pageBySource = new Map(corpus.pages.map(page => [page.source, page]));
const runs = tutorialHistory(JSON.parse(readFileSync(join(root, ".vitepress/tutorial-runs.json"), "utf8")), corpus.pages);
const evidenceForPage = createPageEvidenceBridge({ root, pages: corpus.pages, build, snapshot, repository });
const shared = docsConfig({
  root, site: "sdk", name: "SDK", isPublic: true, repository, build, sidebar: sidebars,
  status: {
    corpus, branch: readGit(root, ["branch", "--show-current"]) || undefined,
    release: lastTag ? {
      "Last tag": lastTag, Date: readGit(root, ["for-each-ref", "--format=%(creatordate:iso-strict)", `refs/tags/${lastTag}`]),
      "Commits on main since": readGit(root, ["rev-list", "--count", `${lastTag}..origin/main`]) || null,
    } : undefined,
    units, checks,
  },
});

const config = withMermaid({
  title: shared.title,
  rewrites: readmeRoute,
  srcExclude: unpublishedMarkdown(root, pages),
  transformPageData(page) {
    assertPublishedPage(page.filePath ?? page.relativePath, pages);
    shared.transformPageData(page);
  },
  vite: {
    ...shared.vite,
    server: { host: "127.0.0.1" },
  },
  // Files beside the server pages are copied at buildEnd, after this check;
  // scripts/lib/docs-links.mjs checks that each linked file exists.
  ignoreDeadLinks: [/^\/docs\/server\/.+\.(?!md$)[a-z]+$/],
  transformHtml: shared.transformHtml,
  // Server pages link files beside them, such as example manifests; the dev
  // server serves them from the source tree, a build needs a copy.
  buildEnd({ outDir }) {
    shared.buildEnd({ outDir });
    const source = join(root, serverDocsPrefix);
    if (!existsSync(source)) return;
    cpSync(source, join(outDir, serverDocsPrefix), {
      recursive: true,
      filter: (path) => statSync(path).isDirectory() || !path.endsWith(".md"),
    });
  },
  markdown: {
    config(markdown) {
      sourceLineLinks(markdown, (from, href) => {
        const target = localLink(root, pages, from, href);
        return target?.file && /\.tsx?$/.test(target.file) ? target.file : undefined;
      }, declarationLine);
      repositoryLinks(markdown);
      provenance(markdown);
      publicationBanners(markdown, unverifiedSources);
      // Treat command and schema placeholders as text while preserving the
      // HTML used by the guides, such as transcript disclosure sections.
      const tags = new Set("a b br details div docsstatus em i img kbd li ol p pre span strong sub summary sup time table tbody td th thead tr ul".split(" "));
      for (const kind of ["html_inline", "html_block"]) {
        markdown.renderer.rules[kind] = (tokens, index) => tokens[index].content.replace(
          /<!--[\s\S]*?-->|<\/?([a-z][\w-]*)(?=[\s>/])/gi,
          (start, tag) => !tag || tags.has(tag.toLowerCase()) ? start : "&lt;" + start.slice(1),
        );
      }
      // GitHub Markdown can quote Vue interpolation as literal inline code.
      const inlineCode = markdown.renderer.rules.code_inline;
      markdown.renderer.rules.code_inline = (tokens, index, ...args) => {
        if (tokens[index].content.includes("{{")) tokens[index].attrSet("v-pre", "");
        return inlineCode(tokens, index, ...args);
      };
    },
    anchor: {
      slugify: githubSlug,
    },
  },
  themeConfig: {
    ...shared.themeConfig,
    search: { provider: "local" },
    outline: [2, 3],
    nav: [
      { text: "Start here", link: "/" },
      { text: "SDK reference", link: "/docs/reference/" },
      { text: "World authoring", link: "/packages/spellkave-author-tools/docs/README" },
      { text: "Decisions", link: "/adr/" },
      ...shared.themeConfig.nav,
    ],
    notFound: {
      title: "NOT IN THE PREVIEW",
      quote: "No documentation page has this address. Restart the preview after adding or renaming a page, or return to the documentation index.",
      linkText: "Back to the documentation",
      link: "/",
    },
  },
});

// The plugin adds Mermaid's transitive dependencies by name. Under pnpm,
// they resolve through Mermaid itself and are pre-bundled with it.
config.vite.optimizeDeps.include = ["mermaid"];

export default config;
