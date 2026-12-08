import { readFileSync } from "node:fs";
import { join } from "node:path";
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

  const packages = entries("docs/reference/index.md", "Packages on npm").map(({ page, item }) => ({
    ...item,
    collapsed: true,
    items: entries(page, "Entry points").map(({ item }) => item),
  }));
  if (!packages.length) throw new Error("docs/reference/index.md: reference sidebar package list is empty");
  const programs = entries("docs/reference/index.md", "Programs").map(({ item }) => item);
  const groups = [];
  const start = "docs/README.md";
  for (const section of readFileSync(join(root, start), "utf8").matchAll(/^## (.+)$/gm)) {
    const text = section[1];
    groups.push({
      text,
      collapsed: true,
      items: entries(start, text).map(({ page, item }) => page === "docs/reference/index.md"
        ? { ...item, collapsed: true, items: [...programs, ...packages] }
        : item),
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
  return { "/docs/reference/": [reference], "/": groups };
}
