import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";

import { maintainerRecordPages } from "./docs-maintainer-records.ts";

export const excludedPages = ["**/allure-results/**", "**/allure-report/**", ...maintainerRecordPages];

/**
 * Server docs from the pinned bindings package, written here at prepare and
 * ignored by git. The viewer shows them; the server owns their text and links.
 */
export const serverDocsPrefix = "docs/server/";

export function markdownPages(root) {
  const listed = (...args) => execFileSync("git", ["ls-files", "-z", ...args], { cwd: root, encoding: "utf8" })
    .split("\0").filter(Boolean);
  const files = [
    ...listed("--cached", "--others", "--exclude-standard", "--", "*.md"),
    ...(existsSync(join(root, serverDocsPrefix))
      ? listed("--others", "--ignored", "--exclude-standard", "--", `${serverDocsPrefix}*.md`) : []),
  ];
  return new Set([...new Set(files)].sort().filter((file) => !maintainerRecordPages.includes(file)).filter((file) => statSync(join(root, file), { throwIfNoEntry: false })?.isFile()));
}

export function githubSlug(heading) {
  return heading.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-");
}

export function localLink(root, pages, from, href) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return;
  const [, rawPath, query = "", hash = ""] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(href);
  const path = decodeURIComponent(rawPath);
  const fragment = decodeURIComponent(hash.slice(1));
  const file = !path ? from : path.startsWith("/")
    ? posix.normalize(path.slice(1) || ".")
    : posix.join(posix.dirname(from), path);
  const normalized = file.replace(/\/$/, "");
  const suffix = query + hash;
  if (normalized === ".." || normalized.startsWith("../")) return { suffix };
  const page = [normalized, normalized.replace(/(?:\.html)?$/, ".md"),
    normalized + "/README.md", normalized + "/index.md"]
    .find((candidate) => pages.has(candidate)) ?? (normalized === "." ? "README.md" : undefined);
  if (page) return { page, fragment, suffix };
  const status = statSync(join(root, normalized), { throwIfNoEntry: false });
  if (status) return { file: normalized, directory: status.isDirectory(), fragment, suffix };
  return { suffix };
}

/**
 * Broken links and anchors, and pages no link path reaches from docs/README.md.
 * `listed` names pages another index places, such as the sidebar built from
 * front matter; the walk starts from them too.
 * Owned served pages must link within the served corpus or use public URLs.
 */
export function checkLinks(root, pages, markdown, listed = [], served = new Set(), owned = served) {
  const documents = new Map([...pages].map((file) => {
    const text = readFileSync(join(root, file), "utf8");
    const tokens = markdown.parse(text, { relativePath: file, path: join(root, file) });
    const anchors = new Set(tokens.filter(({ type }) => type === "heading_open").map((token) => token.attrGet("id")));
    const links = [];
    for (const token of tokens) {
      for (const child of [token, ...token.children ?? []]) {
        if (child.type === "html_inline" || child.type === "html_block") {
          for (const [, anchor] of child.content.matchAll(/<a\b[^>]*\b(?:id|name)=["']([^"']+)["']/gi)) {
            anchors.add(anchor);
          }
        }
        const href = child.type === "link_open" ? child.attrGet("href") :
          child.type === "image" ? child.attrGet("src") : null;
        if (href) links.push({ href, line: (token.map?.[0] ?? 0) + 1 });
      }
    }
    return [file, { anchors, links, lines: text.split("\n").length }];
  }));

  const problems = [];
  const linkedPages = new Map([...pages].map((file) => [file, new Set()]));
  for (const [file, { links }] of documents) {
    for (const { href, line } of links) {
      const target = localLink(root, pages, file, href);
      if (!target) continue;
      if (target.page) linkedPages.get(file).add(target.page);
      if (owned.has(file) && (target.page || target.file) && target.page !== file && !served.has(target.page)) {
        problems.push(`${file}:${line}: unserved link target ${href}; link a served page or a public URL`);
      }
      const where = `${file}:${line}`;
      if (!target.page && !target.file) {
        problems.push(`${where}: missing link target ${href}`);
      } else if (target.page && target.fragment) {
        const { anchors, lines } = documents.get(target.page);
        const range = /^L(\d+)(?:-L(\d+))?$/.exec(target.fragment);
        const found = range ? Number(range[1]) > 0 && Number(range[2] ?? range[1]) <= lines : anchors.has(target.fragment);
        if (!found) problems.push(`${where}: missing anchor #${target.fragment} in ${target.page}`);
      }
    }
  }
  const reachable = new Set(["docs/README.md", ...listed]);
  for (const page of reachable) {
    for (const target of linkedPages.get(page) ?? []) reachable.add(target);
  }
  for (const page of pages) {
    if (!reachable.has(page) && !page.startsWith(serverDocsPrefix)) problems.push(`${page}: unreachable from docs/README.md`);
  }
  return problems;
}
