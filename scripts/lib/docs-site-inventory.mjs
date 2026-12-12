import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { trackedPages } from "@spellkave/docs-theme/build";

/** Only the ignored Markdown prepared from pinned documentation packages. */
export function pinnedMarkdown(root) {
  return execFileSync("git", ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--", "docs/server/*.md"], { cwd: root, encoding: "utf8" })
    .split("\0").filter(Boolean).sort();
}

export function publishedMarkdown(root) {
  return new Set(trackedPages(root, pinnedMarkdown(root)));
}

/** Exclude local Markdown from VitePress's filesystem discovery. */
export function unpublishedMarkdown(root, published = publishedMarkdown(root)) {
  const excluded = [];
  function scan(directory = "") {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const file = directory ? `${directory}/${entry.name}` : entry.name;
      // VitePress itself never discovers these directories. Do not follow links.
      if (entry.isDirectory() && ![".git", "node_modules", "dist"].includes(entry.name)) scan(file);
      else if (entry.isFile() && file.endsWith(".md") && !published.has(file)) excluded.push(file);
    }
  }
  scan();
  return excluded.sort();
}

/** Fail closed if sources change after discovery, including during dev reloads. */
export function assertPublishedPage(page, published) {
  if (page !== "404.md" && !published.has(page)) throw new Error(`Unpublished documentation source: ${page}`);
}
