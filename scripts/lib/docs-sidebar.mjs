import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { localLink } from "./docs-links.mjs";

/**
 * Pages that no hand-written index lists get their place from their path.
 * Each section becomes one group of the start sidebar, placed before the
 * group named by `before`, and lists every page under its prefix.
 */
export const pathSections = [
  { text: "World authoring corpus", prefix: "packages/spellkave-world-manifest/docs/", before: "Maintainers" },
  { text: "Decisions", prefix: "adr/", before: "Maintainers" },
  { text: "Agent skills", prefix: "packages/spellkave-cli/skill/", before: "Maintainers" },
];

function pageTitle(root, file) {
  const heading = /^# (.+)$/m.exec(readFileSync(join(root, file), "utf8"));
  if (!heading) return posix.basename(file, ".md");
  // A trailing parenthesis explains the title; the sidebar keeps the title.
  return heading[1].replace(/`/g, "").replace(/\s+\([^()]*\)$/, "").trim();
}

/** Indexes first, then pages by path; each folder becomes a nested group. */
function pathGroup(root, pages, route, { text, prefix }) {
  const rank = (name) => name === "README.md" ? 0 : name === "index.md" ? 1 : 2;
  const files = [...pages].filter((file) => file.startsWith(prefix)).sort((a, b) => {
    const [left, right] = [a, b].map((file) => posix.basename(file));
    return rank(left) - rank(right) || (a < b ? -1 : a > b ? 1 : 0);
  });
  const items = [];
  const folders = new Map();
  for (const file of files) {
    const item = { text: pageTitle(root, file), link: route(file) };
    const [folder, ...rest] = file.slice(prefix.length).split("/");
    if (!rest.length) { items.push(item); continue; }
    if (!folders.has(folder)) {
      folders.set(folder, { text: folder[0].toUpperCase() + folder.slice(1), collapsed: true, items: [] });
    }
    folders.get(folder).items.push(item);
  }
  const nested = [...folders].sort(([a], [b]) => a < b ? -1 : 1).map(([, group]) => group);
  return { text, collapsed: true, items: [...items, ...nested] };
}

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
  for (const section of pathSections) {
    const group = pathGroup(root, pages, route, section);
    if (!group.items.length) continue;
    const position = groups.findIndex((other) => other.text === section.before);
    groups.splice(position === -1 ? groups.length : position, 0, group);
  }
  const sidebars = { ...indexed, "/docs/reference/": [reference], "/": groups };
  // A page that no sidebar lists can be served and still never be found.
  const listed = new Set([route(start)]);
  (function collect(items) {
    for (const item of items) {
      if (item.link) listed.add(item.link.split(/[?#]/)[0]);
      if (item.items) collect(item.items);
    }
  })(Object.values(sidebars).flat());
  const unplaced = [...pages].filter((file) => !listed.has(route(file))).sort();
  if (unplaced.length) {
    throw new Error(unplaced.map((file) =>
      `${file}: no place in the sidebar; link it from an index or add a path section in scripts/lib/docs-sidebar.mjs`).join("\n"));
  }
  return sidebars;
}
