import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { localLink } from "./docs-links.mjs";
import { maintainerRecordPages } from "./docs-maintainer-records.ts";

/**
 * Pages that no hand-written index lists get their place from their path.
 * Each section becomes one group of the start sidebar, placed before the
 * group named by `before`, and lists every page under its prefixes. An
 * `exclusive` section is the only place of its pages: a guide index that
 * also links them does not list them again.
 */
const recordsSection = { text: "Maintainer records", exclusive: true, before: "Maintainers", prefixes: maintainerRecordPages };

export const pathSections = [
  recordsSection,
  // Authoring pages carry front matter; the sidebar groups them by its kind.
  { text: "Language", before: "Maintainers", byKind: true, prefixes: [
    "packages/spellkave-author-tools/docs/", "packages/spellkave-world-manifest/docs/", "docs/server/validate-wasm/",
  ] },
  // Guides and reports that the behaviour tests generate.
  { text: "Behaviour", exclusive: true, before: "Maintainers", prefixes: [
    "packages/spellkave-cli/docs/", "packages/spellkave-player-mcp/docs/", "packages/spellkave-player-mcp/behaviour/",
  ] },
  // Server docs from the pinned bindings package, written at prepare (never committed).
  { text: "Server", exclusive: true, prefixes: ["docs/server/client/"], before: "Maintainers" },
  { text: "Decisions", prefixes: ["adr/"], before: "Maintainers" },
  { text: "Agent skills", prefixes: ["packages/spellkave-cli/skill/"], before: "Maintainers" },
];
const prefixOf = (section, file) => maintainerRecordPages.includes(file) && section !== recordsSection
  ? undefined : section.prefixes.find((prefix) => file.startsWith(prefix));

/** Pages the sidebar lists by their front matter kind: the index of authoring pages. */
export function kindListedPages(pages) {
  return [...pages].filter((file) => pathSections.some((section) => section.byKind && prefixOf(section, file)));
}

function pageTitle(root, file) {
  const heading = /^# (.+)$/m.exec(readFileSync(join(root, file), "utf8"));
  if (!heading) return posix.basename(file, ".md");
  // A trailing parenthesis explains the title; the sidebar keeps the title.
  return heading[1].replace(/`/g, "").replace(/\s+\([^()]*\)$/, "").trim();
}

/**
 * Source paths of unverified pages, written by scripts/generate-authoring-corpus.ts
 * at prepare (docs/server/ is never committed). Absent before the first prepare.
 */
const UNVERIFIED_LIST = "docs/server/unverified-pages.json";
const REVIEW_GROUP = "Unverified (for review)";
function unverifiedPages(root) {
  try {
    return new Set(JSON.parse(readFileSync(join(root, UNVERIFIED_LIST), "utf8")));
  } catch (error) {
    if (error.code === "ENOENT") return new Set();
    throw error;
  }
}

/** Sidebar group of each front-matter kind, in the order of the agents' docs index. */
const kindGroups = [
  ["Start here", ["overview", "tutorial"]],
  ["Recipes", ["recipe"]],
  ["Guides", ["guide"]],
  ["Patterns", ["pattern"]],
  ["Troubleshooting", ["repair"]],
  ["Worked examples", ["example"]],
  ["Reference", ["reference"]],
];

/** `title` and `kind` from a page's front matter; the generator checks the rest. */
function frontMatter(root, file) {
  const text = readFileSync(join(root, file), "utf8");
  const block = text.startsWith("---\n") ? text.slice(4, text.indexOf("\n---\n", 3)) : "";
  const value = (key) => new RegExp(`^${key}: (.+)$`, "m").exec(block)?.[1].replace(/^"(.*)"$/, "$1").replace(/\\(["\\])/g, "$1");
  return { title: value("title"), kind: value("kind") };
}

/**
 * Pages grouped by the kind in their front matter, sorted by title in each
 * group. Unverified pages, which agents never see listed, get a group of their
 * own after the others, as the retired hand-kept index had.
 */
function kindGroup(root, pages, route, section) {
  const unverified = unverifiedPages(root);
  const all = [...pages].filter((file) => prefixOf(section, file));
  const files = all.filter((file) => !unverified.has(file));
  const meta = new Map(all.map((file) => [file, frontMatter(root, file)]));
  const entry = (file) => ({ text: meta.get(file).title ?? pageTitle(root, file), link: route(file) });
  const groups = kindGroups.map(([text, kinds]) => ({
    text,
    collapsed: true,
    items: files
      .filter((file) => kinds.includes(meta.get(file).kind))
      .map(entry)
      .sort((a, b) => a.text.localeCompare(b.text)),
  }));
  const known = new Set(kindGroups.flatMap(([, kinds]) => kinds));
  const rest = files.filter((file) => !known.has(meta.get(file).kind)).sort();
  if (rest.length) groups.push({ text: "Other", collapsed: true, items: rest.map((file) => ({ text: pageTitle(root, file), link: route(file) })) });
  const review = all.filter((file) => unverified.has(file)).map(entry).sort((a, b) => a.text.localeCompare(b.text));
  if (review.length) groups.push({ text: REVIEW_GROUP, collapsed: true, items: review });
  return { text: section.text, collapsed: true, items: groups.filter(({ items }) => items.length) };
}

/** Indexes first, then pages by path; each folder becomes a nested group. */
function pathGroup(root, pages, route, section) {
  if (section.byKind) return kindGroup(root, pages, route, section);
  const { text } = section;
  const rank = (name) => name === "README.md" ? 0 : name === "index.md" ? 1 : 2;
  const files = [...pages].filter((file) => prefixOf(section, file)).sort((a, b) => {
    const [left, right] = [a, b].map((file) => posix.basename(file));
    return rank(left) - rank(right) || (a < b ? -1 : a > b ? 1 : 0);
  });
  const items = [];
  const folders = new Map();
  for (const file of files) {
    const item = { text: pageTitle(root, file), link: route(file) };
    const [folder, ...rest] = file.slice(prefixOf(section, file).length).split("/");
    if (!rest.length) { items.push(item); continue; }
    if (!folders.has(folder)) {
      folders.set(folder, { text: folder[0].toUpperCase() + folder.slice(1), collapsed: true, items: [] });
    }
    folders.get(folder).items.push(item);
  }
  const nested = [...folders].sort(([a], [b]) => a < b ? -1 : 1).map(([, group]) => group);
  return { text, collapsed: true, items: [...items, ...nested] };
}

/** A hand-written sidebar label fits one line of the sidebar, also when nested. */
export const labelLimit = 26;

/** Index link order is the reading order, including generated package entry points. */
export function documentationSidebars(root, pages, route) {
  const longLabels = [];
  function short(file, item) {
    if (item.text.length > labelLimit) {
      longLabels.push(`${file}: link text "${item.text}" has ${item.text.length} characters; the sidebar shows at most ${labelLimit}`);
    }
    return item;
  }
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
        heading,
        page: target.page,
        item: { text: label.replace(/`/g, ""), link: route(target.page) + target.suffix },
      }];
    });
  }

  // A package's hand-written README sits with that package's generated reference.
  function packageNode(page, item, children) {
    const readme = `packages/spellkave-${posix.basename(page, ".md")}/README.md`;
    const items = pages.has(readme) ? [{ text: "Package README", link: route(readme) }, ...children] : children;
    return items.length ? { ...item, collapsed: true, items } : item;
  }
  const attached = (file) => /^packages\/spellkave-[^/]+\/README\.md$/.test(file)
    && pages.has(`docs/reference/${file.split("/")[1].replace(/^spellkave-/, "")}.md`);

  // An index under docs/ lists its guides in reading order. Reference pages and
  // package READMEs it also links have their one place in the reference group.
  function guideIndex(page, item) {
    const directory = posix.dirname(page) + "/";
    const all = entries(page);
    const linked = new Set(all.map(({ page }) => page));
    const missing = [...pages].filter((file) => file !== page && file.startsWith(directory) && !linked.has(file)
      && !pathSections.some((section) => section.exclusive && prefixOf(section, file)));
    if (missing.length) throw new Error(missing.map((file) => `${page}: no sidebar link for ${file}`).join("\n"));
    // Background links point at concepts and internals, which have their own groups.
    const seen = new Set();
    const elsewhere = (target) => target.startsWith("docs/reference/") || attached(target)
      || pathSections.some((section) => section.exclusive && prefixOf(section, target));
    const items = all.filter(({ heading, page: target, item }) => {
      if (heading === "Background" || elsewhere(target) || seen.has(item.link)) return false;
      seen.add(item.link);
      return true;
    }).map(({ item }) => short(page, item));
    return items.length ? { ...item, collapsed: true, items } : item;
  }

  // Under its package an entry point is named by its subpath alone.
  const packages = entries("docs/reference/index.md", "Packages on npm").map(({ page, item }) =>
    packageNode(page, { ...item, text: item.text.replace(/^@[^/]+\//, "") },
      entries(page, "Entry points").map(({ item: entry }) => ({
        ...entry,
        text: entry.text.startsWith(item.text) ? entry.text.slice(item.text.length) || "main entry" : entry.text,
      }))));
  if (!packages.length) throw new Error("docs/reference/index.md: reference sidebar package list is empty");
  const programs = entries("docs/reference/index.md", "Programs").map(({ page, item }) =>
    packageNode(page, item, entries(page, "Commands").map(({ item }) => item)));
  const groups = [];
  const start = "docs/README.md";
  for (const section of readFileSync(join(root, start), "utf8").matchAll(/^## (.+)$/gm)) {
    const text = section[1];
    groups.push({
      text,
      collapsed: true,
      items: entries(start, text).map(({ page, item }) => {
        if (!page.startsWith("docs/reference/")) short(start, item);
        if (page === "docs/reference/index.md") return { ...item, collapsed: true, items: [...programs, ...packages] };
        // A multi-page generated reference lists its pages under "## Pages" in its index.
        if (/^docs\/reference\/.+\/index\.md$/.test(page)) {
          const children = entries(page, "Pages").map(({ item }) => item);
          if (children.length) return { ...item, collapsed: true, items: children };
        }
        if (/^docs\/[^/]+\/README\.md$/.test(page)) return guideIndex(page, item);
        return item;
      }),
    });
  }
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
  if (longLabels.length) throw new Error(longLabels.join("\n"));
  for (const section of pathSections) {
    const group = pathGroup(root, pages, route, section);
    if (!group.items.length) continue;
    const position = groups.findIndex((other) => other.text === section.before);
    groups.splice(position === -1 ? groups.length : position, 0, group);
  }
  // An unverified page that an index lists elsewhere says so in its label.
  const unverified = new Set([...unverifiedPages(root)].map(route));
  (function mark(items, review) {
    for (const item of items) {
      if (item.link && !review && unverified.has(item.link.split(/[?#]/)[0])) item.text += " (unverified)";
      if (item.items) mark(item.items, review || item.text === REVIEW_GROUP);
    }
  })(groups, false);
  // One sidebar for every page: the navigation does not change under the reader.
  const sidebars = { "/": groups };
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
