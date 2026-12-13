import assert from "node:assert/strict";
import { test } from "node:test";
import { compareCorpora, formatReport, readCorpus } from "../lib/docs-release-corpus.mjs";

const page = (id, body = "text", extra = {}) => ({ id, body, meta: { title: id }, ...extra });

test("reports sorted additions, removals and changed content independently", () => {
  const difference = compareCorpora(
    [page("z-new"), page("a-new"), page("same"), page("body", "edited"), page("metadata", "text", { meta: { title: "edited" } }), page("example", "text", { toml: "new" })],
    [page("same"), page("body"), page("metadata"), page("example", "text", { toml: "old" }), page("gone")],
  );
  assert.deepEqual(difference, { new: ["a-new", "z-new"], gone: ["gone"], changed: ["body", "example", "metadata"] });
  assert.match(formatReport({ cliVersion: "1.2.3", corpusVersion: "1.2.3", mainRevision: "abc", difference }), /main revision: abc\nnew: 2\n  a-new/);
});

test("ignores build provenance, dates and object property order", () => {
  assert.deepEqual(compareCorpora(
    [page("same", "text", { updated: "today", provenance: { version: "0.0.0" } })],
    [{ meta: { title: "same" }, body: "text", id: "same", updated: "yesterday", provenance: { version: "1.2.3" } }],
  ), { new: [], gone: [], changed: [] });
});

test("rejects an empty, malformed or duplicate release corpus", () => {
  for (const release of [[], {}, [page("x"), page("x")], [{ id: "x" }]]) {
    assert.throws(() => compareCorpora([page("x")], release), /release corpus/);
  }
  assert.throws(() => compareCorpora([page("x"), page("x")], [page("x")]), /main corpus has duplicate/);
});

test("reads generated source and packed modules as JSON without executing code", () => {
  const json = JSON.stringify([page("fixture")]);
  assert.deepEqual(readCorpus(`export const DOCS_PAGES: DocsPageRecord[] = ${json};`), [page("fixture")]);
  assert.deepEqual(readCorpus(`throw new Error('never run');\nexport const DOCS_PAGES = ${json};`), [page("fixture")]);
  for (const text of ["", "export const DOCS_PAGES = process.exit(99);", "export const DOCS_PAGES = []; export const DOCS_PAGES = [];"]) {
    assert.throws(() => readCorpus(text));
  }
});
