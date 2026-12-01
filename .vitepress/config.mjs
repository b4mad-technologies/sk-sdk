import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { withMermaid } from "vitepress-plugin-mermaid";

const root = fileURLToPath(new URL("../", import.meta.url));

// The repo is the source directory so links between packages keep their paths.
const pages = [...new Set(execFileSync("git", [
  "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md",
], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean))].sort();

const pageSet = new Set(pages);
const repository = "https://github.com/b4mad-technologies/sk-sdk";

function repositoryLinks(markdown) {
  const link = markdown.renderer.rules.link_open;
  markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const href = tokens[index].attrGet("href");
    if (href && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) {
      const [, path, suffix] = /^([^?#]*)(.*)$/.exec(href);
      const file = path.startsWith("/")
        ? posix.normalize(decodeURIComponent(path.slice(1)))
        : posix.join(dirname(env.relativePath), decodeURIComponent(path));
      if (file === "README.md") {
        tokens[index].attrSet("href", "/index.md" + suffix);
      } else if (file !== ".." && !file.startsWith("../") && !pageSet.has(file)) {
        const status = statSync(root + file, { throwIfNoEntry: false });
        const landing = [file + "/README.md", file + "/index.md"].find((page) => pageSet.has(page));
        if (status?.isDirectory() && landing) {
          tokens[index].attrSet("href", "/" + landing + suffix);
        } else if (status) {
          // GitHub serves repository files and directories such as TOML examples
          // and source listings that have no page in the viewer.
          const kind = status.isDirectory() ? "tree" : "blob";
          tokens[index].attrSet("href", repository + "/" + kind + "/main/" + encodeURI(file) + suffix);
        }
      }
    }
    return link(tokens, index, options, env, self);
  };
}

function item(file) {
  const title = readFileSync(new URL("../" + file, import.meta.url), "utf8")
    .match(/^# (.+)$/m)?.[1].replaceAll("`", "");
  return { text: title ?? file.split("/").at(-1).replace(/\.md$/, ""), link: "/" + file.replace(/\.md$/, "") };
}

const packages = Map.groupBy(pages.filter((file) => file.startsWith("packages/")), (file) => file.split("/")[1]);

export default withMermaid({
  title: "Spellkave SDK",
  rewrites: { "README.md": "index.md" },
  srcExclude: ["**/allure-results/**", "**/allure-report/**"],
  vite: {
    server: { host: "127.0.0.1" },
    // The dependency graph is linked through Mermaid under pnpm.
    optimizeDeps: { include: ["mermaid"] },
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
      slugify: (heading) => heading.trim().toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-"),
    },
  },
  themeConfig: {
    search: { provider: "local" },
    outline: [2, 3],
    nav: [
      { text: "Packages", link: "/docs/inventory" },
      { text: "Decisions", link: "/adr/README" },
    ],
    sidebar: [
      {
        text: "Repository",
        items: [
          { text: "SDK overview", link: "/" },
          item("docs/inventory.md"),
          item("PROVENANCE.md"),
          { text: "Decision records", link: "/adr/README" },
        ],
      },
      ...[...packages].map(([name, files]) => ({
        text: name.replace(/^spellkave-/, "@spellkave/").replace("@spellkave/mcp", "@spellkave/player-mcp"),
        collapsed: true,
        items: files.map(item),
      })),
    ],
  },
});
