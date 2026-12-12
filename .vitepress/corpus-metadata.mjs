import { readFileSync } from "node:fs";
import { join } from "node:path";
import { trackedPages } from "@spellkave/docs-theme/build";
import { listAuthoringDocs } from "../packages/spellkave-author-tools/src/docs-corpus.ts";
import { parseDocsPage } from "../packages/spellkave-author-tools/src/docs-front-matter.ts";
import { sdkPageId } from "../packages/spellkave-author-tools/scripts/docs-pages.ts";

/** Preserve each source page's metadata while reusing the served corpus's quality. */
export function sdkCorpusMetadata(root) {
  const docs = listAuthoringDocs();
  const sources = new Set(docs.map((doc) => doc.source_path));
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  // The agent corpus merges some worked examples into concept pages. The site
  // inventories their separate Markdown files, with the same checked verdict.
  for (const source of trackedPages(root)) {
    if (sources.has(source) || !source.startsWith("packages/spellkave-world-manifest/docs/examples/")) continue;
    const { meta } = parseDocsPage(readFileSync(join(root, source), "utf8"), source, "sdk");
    const verdict = byId.get(sdkPageId(source));
    if (!verdict) throw new Error(`Missing existing quality verdict for ${source}`);
    docs.push({ ...meta, source_path: source, quality: verdict.quality });
  }
  return docs.map(({ source_path, title, summary, kind, audience, tags, quality, updated, publication }) =>
    ({ source_path, title, summary, kind, audience, tags, quality, updated, publication }));
}
