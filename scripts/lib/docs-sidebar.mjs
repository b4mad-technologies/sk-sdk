import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { localLink } from "./docs-links.mjs";

/** Index link order is the reading order, including generated package entry points. */
export function documentationSidebars(root, pages, route) {
  function entries(file, section) {
    let heading;
    return readFileSync(join(root, file), "utf8").split("\n").flatMap((line) => {
      const title = /^## (.+)$/.exec(line);
      if (title) heading = title[1];
      const match = /^- \[([^\]]+)\]\(([^)]+)\)/.exec(line);
      if (!match || (section && heading !== section)) return [];
      const [, label, href] = match;
      const target = localLink(root, pages, file, href);
      if (!target?.page) throw new Error(`${file}: sidebar link has no page: ${href}`);
      return [{
        page: target.page,
        item: { text: label.replace(/`/g, ""), link: route(target.page) + target.suffix },
      }];
    });
  }

  function sections(file) {
    return [...readFileSync(join(root, file), "utf8").matchAll(/^## (.+)$/gm)]
      .map(([, text]) => ({
        text,
        collapsed: true,
        items: entries(file, text).map(({ item }) => item),
      }));
  }

  const indexed = {};
  function productIndex(page, item) {
    const directory = posix.dirname(page) + "/";
    const linked = new Set(entries(page).map(({ page }) => page));
    const missing = [...pages].filter((file) => file !== page && file.startsWith(directory) && !linked.has(file));
    if (missing.length) throw new Error(missing.map((file) => `${page}: no sidebar link for ${file}`).join("\n"));
    indexed["/" + directory] = [item, ...sections(page)];
  }

  const packages = entries("docs/reference/index.md", "Packages on npm").map(({ page, item }) => ({
    ...item,
    collapsed: true,
    items: entries(page, "Entry points").map(({ item }) => item),
  }));
  if (!packages.length) throw new Error("docs/reference/index.md: reference sidebar package list is empty");
  const programs = entries("docs/reference/index.md", "Programs").map(({ page, item }) => {
    const commands = entries(page, "Commands").map(({ item }) => item);
    return commands.length ? { ...item, collapsed: true, items: commands } : item;
  });
  const groups = [];
  const start = "docs/README.md";
  for (const section of readFileSync(join(root, start), "utf8").matchAll(/^## (.+)$/gm)) {
    const text = section[1];
    groups.push({
      text,
      collapsed: true,
      items: entries(start, text).map(({ page, item }) => {
        if (page === "docs/reference/index.md") return { ...item, collapsed: true, items: [...programs, ...packages] };
        // A multi-page generated reference lists its pages under "## Pages" in its index.
        if (/^docs\/reference\/.+\/index\.md$/.test(page)) {
          const children = entries(page, "Pages").map(({ item }) => item);
          if (children.length) return { ...item, collapsed: true, items: children };
        }
        if (/^docs\/[^/]+\/README\.md$/.test(page)) productIndex(page, item);
        return item;
      }),
    });
  }
  // Reference pages have their own reading order; an unknown guide must never
  // become a generated page's default next-page destination.
  const reference = groups.find((group) => group.items.some((item) => item.link === route("docs/reference/index.md")));
  if (!reference) throw new Error(`${start}: missing reference index link`);
  const counts = new Map();
  function countLinks(items) {
    for (const item of items) {
      if (item.link) {
        const path = item.link.split(/[?#]/)[0];
        counts.set(path, (counts.get(path) ?? 0) + 1);
      }
      if (item.items) countLinks(item.items);
    }
  }
  countLinks([reference]);
  const problems = [...pages].filter((file) => file.startsWith("docs/reference/"))
    .flatMap((file) => {
      const count = counts.get(route(file)) ?? 0;
      return count === 1 ? [] : [`${file}: reference sidebar has ${count} entries; expected exactly one`];
    });
  if (problems.length) throw new Error(problems.join("\n"));
  // Installed corpus guides retain their source paths and use their product's
  // navigation. Keep the generated reference tree independent of these guides.
  for (const [legacy, product] of [
    ["player-and-npc", "sdk"], ["run-and-test", "cli"], ["build-tools", "authoring"],
  ]) {
    const sidebar = indexed[`/docs/${product}/`];
    if (sidebar) indexed[`/docs/guides/${legacy}/`] = sidebar;
  }
  return { ...indexed, "/docs/reference/": [reference], "/": groups };
}
