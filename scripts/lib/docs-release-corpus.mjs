import ts from "typescript";

/** Read the generated JSON literal as data; never import a downloaded module. */
export function readCorpus(text) {
  const source = ts.createSourceFile("corpus.ts", text, ts.ScriptTarget.Latest, true);
  const declarations = source.statements.flatMap((statement) =>
    ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []);
  const matches = declarations.filter((declaration) => declaration.name.getText(source) === "DOCS_PAGES");
  if (source.parseDiagnostics.length || matches.length !== 1 || !matches[0].initializer) {
    throw new Error("Expected one generated DOCS_PAGES JSON literal");
  }
  return JSON.parse(matches[0].initializer.getText(source));
}

function index(pages, label) {
  if (!Array.isArray(pages) || !pages.length) throw new Error(`${label} corpus is empty or invalid`);
  const result = new Map();
  for (const page of pages) {
    if (!page || typeof page.id !== "string" || !page.id.trim() || typeof page.body !== "string") {
      throw new Error(`${label} corpus has an invalid page`);
    }
    if (result.has(page.id)) throw new Error(`${label} corpus has duplicate page id: ${page.id}`);
    result.set(page.id, page);
  }
  return result;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}

function content(page) {
  // The packer stamps provenance versions; git history supplies updated dates.
  // Neither is a change to the page's content or authored metadata.
  const { provenance, updated, ...rest } = page;
  return JSON.stringify(canonical(rest));
}

/** New/gone are relative to the release. Content includes metadata and examples. */
export function compareCorpora(mainPages, releasedPages) {
  const main = index(mainPages, "main");
  const released = index(releasedPages, "release");
  return {
    new: [...main.keys()].filter((id) => !released.has(id)).sort(),
    gone: [...released.keys()].filter((id) => !main.has(id)).sort(),
    changed: [...main.keys()].filter((id) => released.has(id) && content(main.get(id)) !== content(released.get(id))).sort(),
  };
}

export function formatReport({ cliVersion, corpusVersion, mainRevision, difference }) {
  return [
    `Released @spellkave/cli: ${cliVersion}`,
    `Corpus @spellkave/author-tools: ${corpusVersion}`,
    `main revision: ${mainRevision}`,
    ...Object.entries(difference).flatMap(([kind, ids]) => [`${kind}: ${ids.length}`, ...ids.map((id) => `  ${id}`)]),
  ].join("\n") + "\n";
}
