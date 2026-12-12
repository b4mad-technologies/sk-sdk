import { isServerPage, type BindingsDocsFile } from "../../packages/spellkave-author-tools/src/docs-front-matter.ts";
import { posix } from "node:path";

/**
 * Package files outside the served corpus are available on the public docs site.
 * Give their links an absolute destination in both prepared copies and tool prose.
 * Leave served page links relative so spellkave_docs can resolve them within its corpus.
 */
export function publicBindingsLinks(files: readonly BindingsDocsFile[]): BindingsDocsFile[] {
  const paths = new Set(files.map((file) => file.path));
  const served = new Set(files.filter(isServerPage).map((file) => file.path));
  return files.map((file) => {
    if (!served.has(file.path)) return file;
    const text = file.text.replace(/\]\(([^\s)]+)\)/g, (link, href) => {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(href)) return link;
      const [, path = "", suffix = ""] = /^([^?#]*)(.*)$/.exec(href)!;
      const target = posix.join(posix.dirname(file.path), path);
      if (!paths.has(target) || served.has(target)) return link;
      const route = target.replace(/\.md$/, "");
      return `](https://sdk-docs.spellkave.com/docs/server/client/${route}${suffix})`;
    });
    return { ...file, text };
  });
}
