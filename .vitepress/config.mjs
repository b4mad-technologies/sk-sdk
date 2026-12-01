import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withMermaid } from "vitepress-plugin-mermaid";
import { excludedPages, githubSlug, localLink, markdownPages } from "../scripts/lib/docs-links.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
// The repo is the source directory so links between packages keep their paths.
const pages = markdownPages(root);
const repository = "https://github.com/b4mad-technologies/sk-sdk";

function repositoryLinks(markdown) {
  const link = markdown.renderer.rules.link_open;
  markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const href = tokens[index].attrGet("href");
    if (href) {
      const from = env.relativePath === "index.md" ? "README.md" : env.relativePath;
      const target = localLink(root, pages, from, href);
      if (target?.page) {
        const { page, fragment, suffix } = target;
        const path = page === "README.md" ? "index.md" : page;
        const url = /^L\d+(?:-L\d+)?$/.test(fragment)
          ? repository + "/blob/main/" + encodeURI(page)
          : "/" + encodeURI(path);
        if (!href.startsWith("#") || url.startsWith("https:")) tokens[index].attrSet("href", url + suffix);
      } else if (target?.file) {
        // GitHub serves repository files and directories such as TOML examples
        // and source listings that have no page in the viewer.
        const kind = target.directory ? "tree" : "blob";
        tokens[index].attrSet("href", repository + "/" + kind + "/main/" + encodeURI(target.file) + target.suffix);
      }
    }
    return link(tokens, index, options, env, self);
  };
}

function item(file) {
  const title = readFileSync(join(root, file), "utf8")
    .match(/^# (.+)$/m)?.[1].replaceAll("`", "");
  const path = file.replace(/\.md$/, "").replace(/\/index$/, "/");
  return { text: title ?? file.split("/").at(-1).replace(/\.md$/, ""), link: "/" + path };
}

const packages = Map.groupBy([...pages].filter((file) => file.startsWith("packages/")), (file) => file.split("/")[1]);

for (const file of pages) {
  if (!file.startsWith("docs/reference/") || file === "docs/reference/index.md") continue;
  const directory = "spellkave-" + file.split("/").at(-1).replace(/\.md$/, "");
  packages.set(directory, [...packages.get(directory) ?? [], file]);
}

const config = withMermaid({
  title: "Spellkave SDK",
  rewrites: { "README.md": "index.md" },
  srcExclude: excludedPages,
  vite: {
    server: { host: "127.0.0.1" },
  },
  markdown: {
    config(markdown) {
      repositoryLinks(markdown);
      // Treat command and schema placeholders as text while preserving the
      // HTML used by the guides, such as transcript disclosure sections.
      const tags = new Set("a b br details div em i img kbd li ol p pre span strong sub summary sup table tbody td th thead tr ul".split(" "));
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
    search: { provider: "local" },
    outline: [2, 3],
    nav: [
      { text: "Packages", link: "/docs/inventory" },
      { text: "API reference", link: "/docs/reference/" },
      { text: "Bindings versions", link: "/docs/bindings" },
      { text: "Decisions", link: "/adr/README" },
    ],
    sidebar: [
      {
        text: "Repository",
        items: [
          { text: "SDK overview", link: "/" },
          item("docs/inventory.md"),
          { text: "Bindings versions", link: "/docs/bindings" },
          item("PROVENANCE.md"),
          { text: "Decision records", link: "/adr/README" },
        ],
      },
      ...[...packages].sort(([a], [b]) => a.localeCompare(b)).map(([directory, files]) => {
        const manifest = join(root, "packages", directory, "package.json");
        return {
          text: existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")).name : directory,
          collapsed: true,
          items: files.map((file) => file.startsWith("docs/reference/")
            ? { ...item(file), text: "API reference" }
            : item(file)),
        };
      }),
    ],
  },
});

// The plugin adds Mermaid's transitive dependencies by name. Under pnpm,
// they resolve through Mermaid itself and are pre-bundled with it.
config.vite.optimizeDeps.include = ["mermaid"];

export default config;
