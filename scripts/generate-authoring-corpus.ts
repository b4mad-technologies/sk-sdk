// embedded-manifest: {"category": "toml_embedder", "rationale": "the corpus generator serializes committed example TOML into the package's drift-gated source"}
// Generates the docs index of @spellkave/author-tools from page front matter.
// Sources: the server's client pages in the pinned @spellkave/bindings package,
// the language reference pages of @spellkave/validate-wasm, and every SDK page
// (packages/spellkave-author-tools/docs, packages/spellkave-world-manifest/docs
// and a few guides under docs/). Derived source dates and package provenance
// supplement page front matter during preparation.
//
// A worked example's `expectedDiagnostics` is not authored: it is the wasm
// validator's verdict, checked against the committed `<id>.diagnostics.json`
// golden. Only --update-diagnostics rewrites goldens, for review.
//
// The output `docs-pages.generated.ts` is an ignored, prepared build input;
// `--check` rejects missing or stale bytes without writing. Preparation also
// writes the viewer copies of the server pages under the ignored docs/server/.
//
// Import the validator directly so corpus generation can run before world-author is loaded.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validate_manifest_toml } from "@spellkave/validate-wasm";
import { publicBindingsLinks } from "./lib/docs-bindings-links.ts";
import { emptyWorldReference } from "./lib/empty-world-reference.ts";
import { bindingsVersion, listBindingsDocs } from "../packages/spellkave-author-tools/src/node/bindings-docs.ts";
import {
	type BindingsDocsFile,
	LANGUAGE_VIEWER_DIR,
	languageReferencePages,
	readSdkPages,
	readServerPages,
	SERVER_VIEWER_DIR,
} from "../packages/spellkave-author-tools/scripts/docs-pages.ts";
import type { DocsPageRecord } from "../packages/spellkave-author-tools/src/docs-front-matter.ts";
import { isServerPage } from "../packages/spellkave-author-tools/src/docs-front-matter.ts";
import { servedDoc } from "../packages/spellkave-author-tools/src/docs-served.ts";

// Package scripts run in their own directory; all inputs belong to this checkout.
process.chdir(fileURLToPath(new URL("..", import.meta.url)));

/** Diagnostic codes the wasm validator emits for a TOML (empty = clean). */
function diagnosticCodes(toml: string): string[] {
	const raw = JSON.parse(validate_manifest_toml(toml)) as Array<{ code: string }>;
	return raw.map((d) => d.code);
}

/** Reviewed validator goldens survive independently of the ignored corpus. */
function checkedDiagnostics(id: string, toml: string): string[] {
	const actual = diagnosticCodes(toml);
	const path = `${EXAMPLES_DIR}/${id}.diagnostics.json`;
	if (process.argv.includes("--update-diagnostics")) {
		writeFileSync(path, `${JSON.stringify(actual, null, "\t")}\n`, "utf8");
	}
	let expected: unknown;
	try {
		expected = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		throw new Error(`${path} is missing or invalid; review validator changes and run node scripts/generate-authoring-corpus.ts --update-diagnostics explicitly`);
	}
	if (!Array.isArray(expected) || !expected.every(code => typeof code === "string") || JSON.stringify(expected) !== JSON.stringify(actual)) {
		throw new Error(`${path} differs from current wasm diagnostics; review validator changes and run node scripts/generate-authoring-corpus.ts --update-diagnostics explicitly`);
	}
	return expected;
}

const EXAMPLES_DIR = "packages/spellkave-world-manifest/docs/examples";
const OUTPUT_PATH = "packages/spellkave-author-tools/src/docs-pages.generated.ts";
/** Read by scripts/lib/docs-sidebar.mjs, which names the same path. */
const UNVERIFIED_LIST_PATH = "docs/server/unverified-pages.json";

/** Emit a value as a JS literal via JSON — exact round-trip, escapes backticks/newlines/`${`. */
function lit(value: unknown): string {
	return JSON.stringify(value);
}

// CI-gate exception markers the OUTPUT carries (grammar:
// packages/spellkave-gates/src/ci-allow.ts). Two gates scan the generated corpus and would
// otherwise flag it: it embeds manifest TOML that is doc prose rather than a
// standalone document, and it embeds guide prose that quotes a `SELECT * FROM`
// example. Emitting the markers from here rather than hand-editing the output
// is the point — a regeneration cannot silently drop them.
//
// The token is assembled rather than written out because this generator sits
// inside a scanned tree itself: a literal here would read as a marker ON this
// file (which embeds no manifest and opens no subscription) instead of one it
// EMITS, and the gate would rightly call it stale.
const ALLOW = `ci-${"allow"}`;
const EMITTED_SCHEMA_ALLOW = `// ${ALLOW}(embedded-manifest-schema): generated corpus, drift-gated byte-exact against the source TOML it was built from`;
const EMITTED_RAW_SQL_ALLOW_START = `// ${ALLOW}-start(raw-sql): guide prose embedded verbatim from the docs tree; a SQL snippet in here is an example someone typed into a guide, never a subscription call`;
const EMITTED_RAW_SQL_ALLOW_END = `// ${ALLOW}-end(raw-sql)`;

/** The package's docs/client tree, paths relative to docs/client, and its version. */
async function bindingsClientDocs(): Promise<{ version: string; files: BindingsDocsFile[] }> {
	const files = (await listBindingsDocs("client")).map((file) => ({
		path: file.path.slice("client/".length),
		text: file.text,
	}));
	return { version: bindingsVersion(), files: publicBindingsLinks(files) };
}

/**
 * The language reference pages @spellkave/validate-wasm ships (generated by the
 * server from the language crates), read from the pinned package at prepare and
 * rewritten for an empty world (see scripts/lib/empty-world-reference.ts).
 */
function languageReference(): { version: string; read: (id: string) => string } {
	const path = (id: string) => fileURLToPath(import.meta.resolve(`@spellkave/validate-wasm/docs/${id}.md`));
	const manifest = JSON.parse(readFileSync(join(dirname(path("manifest-format")), "..", "package.json"), "utf8")) as { version: string };
	return { version: manifest.version, read: (id) => emptyWorldReference(readFileSync(path(id), "utf8")) };
}

/** Every served page with its front matter, body and worked manifest. */
function readPages(client: BindingsDocsFile[], version: string): DocsPageRecord[] {
	const language = languageReference();
	return [
		...readServerPages(client, version),
		...languageReferencePages(language.read, language.version),
		...readSdkPages(checkedDiagnostics),
	];
}

/** The index module: every page with its front matter, body and worked manifest. */
function renderPages(pages: DocsPageRecord[]): string {
	const revision = `sha256:${createHash("sha256")
		.update(JSON.stringify({
			pages,
			// Unverified marking, metadata projection and serving semantics change what a caller reads.
			sources: [
				"scripts/generate-authoring-corpus.ts",
				"scripts/lib/empty-world-reference.ts",
				"scripts/lib/docs-bindings-links.ts",
				"packages/spellkave-author-tools/scripts/docs-pages.ts",
				"packages/spellkave-author-tools/src/docs-front-matter.ts",
				"packages/spellkave-author-tools/src/docs-verification.ts",
				"packages/spellkave-author-tools/src/docs-corpus.ts",
				"packages/spellkave-author-tools/src/docs-served.ts",
				"packages/spellkave-tool-contracts/src/docs-metadata.ts",
			].map((path) => readFileSync(path, "utf8")),
		}))
		.digest("hex")}`;
	return `// GENERATED by scripts/generate-authoring-corpus.ts — DO NOT EDIT BY HAND.
// embedded-manifest: {"category":"generated_toml_corpus","rationale":"generated docs index; server client pages carry their example manifests verbatim from the pinned package"}
${EMITTED_SCHEMA_ALLOW}
// Sources: server client pages, the language reference pages and every SDK page,
// each with front matter; see the generator.
${EMITTED_RAW_SQL_ALLOW_START}
import type { DocsPageRecord } from "./docs-front-matter";

// Content identity of the whole served corpus.
export const DOCS_CORPUS_REVISION = ${lit(revision)};

export const DOCS_PAGES: DocsPageRecord[] = ${lit(pages)};
${EMITTED_RAW_SQL_ALLOW_END}
`;
}

/**
 * The viewer shows the package's docs/client tree and the language reference
 * pages from an ignored folder. Each page names the package and version it
 * comes from; links outside the served corpus point at the public docs site.
 */
function writeServerViewerPages(version: string, client: BindingsDocsFile[]): void {
	rmSync(LANGUAGE_VIEWER_DIR, { recursive: true, force: true });
	mkdirSync(LANGUAGE_VIEWER_DIR, { recursive: true });
	const language = languageReference();
	for (const page of languageReferencePages(language.read, language.version)) {
		const note = `<!-- Generated by @spellkave/validate-wasm ${language.version} (docs/${page.id}.md). Do not edit. -->\n\n`;
		const [heading, ...rest] = page.body.split("\n");
		// Title and kind place the copy in the viewer's sidebar.
		const head = `---\ntitle: ${JSON.stringify(page.meta.title)}\nkind: reference\n---\n\n`;
		writeFileSync(page.source_path, head + [heading, "", note.trimEnd(), ...rest].join("\n"), "utf8");
	}
	// Build the copy beside the folder and swap it in by rename, so a viewer
	// build running at the same time never reads a half-written tree.
	const fresh = `${SERVER_VIEWER_DIR}.${process.pid}.tmp`;
	const stale = `${SERVER_VIEWER_DIR}.${process.pid}.old`;
	rmSync(fresh, { recursive: true, force: true });
	for (const file of client) {
		const path = join(fresh, file.path);
		mkdirSync(dirname(path), { recursive: true });
		let text = file.text;
		if (file.path.endsWith(".md")) {
			const note = `<!-- Generated by @spellkave/bindings ${version} (docs/client/${file.path}). Do not edit. -->\n\n`;
			const end = text.startsWith("---\n") ? text.indexOf("\n---\n", 3) + "\n---\n".length : 0;
			text = `${text.slice(0, end)}${note}${text.slice(end)}`;
		}
		writeFileSync(path, text, "utf8");
	}
	mkdirSync(fresh, { recursive: true });
	let replaced = false;
	try {
		renameSync(SERVER_VIEWER_DIR, stale);
		replaced = true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	renameSync(fresh, SERVER_VIEWER_DIR);
	if (replaced) rmSync(stale, { recursive: true, force: true });
}

function writeAtomically(path: string, content: string): void {
	// Readers and concurrent preparation see a complete old or new module.
	const temporary = `${path}.${process.pid}.tmp`;
	try {
		writeFileSync(temporary, content, "utf8");
		renameSync(temporary, path);
	} finally {
		rmSync(temporary, { force: true });
	}
}

/**
 * The viewer's sidebar marks unverified pages (see docs-served.ts); it reads
 * their paths from this ignored file, rewritten with the corpus.
 */
function writeUnverifiedList(pages: DocsPageRecord[]): void {
	const serverOrigin = new Set(pages.filter((page) => page.source !== "sdk").map((page) => page.id));
	const unverified = pages
		.filter((page) => servedDoc(page, serverOrigin).publication?.content_status === "unverified")
		.map((page) => page.source_path)
		.sort();
	writeAtomically(UNVERIFIED_LIST_PATH, `${JSON.stringify(unverified, null, "\t")}\n`);
}

async function main(): Promise<void> {
	const check = process.argv.includes("--check");
	const prepare = process.argv.includes("--prepare");
	if (check && process.argv.includes("--update-diagnostics")) {
		throw new Error("--check cannot update diagnostics");
	}
	const client = await bindingsClientDocs();
	const skipped = client.files.filter((file) => file.path.endsWith(".md") && !isServerPage(file));
	if (skipped.length) console.error(`[authoring-corpus] Skipping client pages without front matter: ${skipped.map((file) => file.path).join(", ")}`);
	const pages = readPages(client.files, client.version);
	const outputs = new Map([[OUTPUT_PATH, renderPages(pages)]]);
	const stale = [...outputs].filter(([path, expected]) => {
		try {
			return readFileSync(path, "utf8") !== expected;
		} catch {
			// An absent prepared file is actionable in check mode and generated otherwise.
			return true;
		}
	});

	if (check) {
		for (const [path] of stale) {
			console.error(`${path} is missing or stale; run: npx tsx scripts/generate-authoring-corpus.ts`);
		}
		if (stale.length) process.exitCode = 1;
		else console.log(`[authoring-corpus] OK — generated corpus matches its sources.`);
		return;
	}

	for (const [path, expected] of stale) writeAtomically(path, expected);
	writeServerViewerPages(client.version, client.files);
	writeUnverifiedList(pages);
	if (!prepare) console.log(`[authoring-corpus] wrote ${OUTPUT_PATH}`);
}

await main();
