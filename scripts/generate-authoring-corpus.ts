// embedded-manifest: {"category": "toml_embedder", "rationale": "the corpus generator serializes committed example TOML into the package's drift-gated source"}
// Generates the world-author corpus from the single source of truth — the
// package-local `packages/spellkave-world-manifest/docs/**` prose (R1/D5,
// #1968: physically moved off `docs/modding/**` so the package is
// self-contained and ships full prose, not a repo-checkout-dependent
// summary) — instead of the hand-copied inline consts that used to drift
// (ADR-0047 D-2). Two halves:
//
//   - EXAMPLES: `docs/examples/*.toml` plus a per-example `*.meta.json`
//     sidecar. The `.toml` is the example bytes; the sidecar carries
//     title/intent/tags only — the sidecar's `body` field was retired
//     (authoring-doc-evidence task 5.1 rider): it was already dead (the
//     example's own `.md` walkthrough is the served prose, same ingestion
//     rule as every other doc below) and this generator never read it into
//     the output; `expectedDiagnostics` is NOT authored — it is a snapshot
//     retained in committed per-example `.diagnostics.json` goldens. Preparation
//     checks current wasm behaviour against them; only --update-diagnostics
//     captures changed goldens for review, never an ordinary preparation run
//     (ADR-0047 D-2, keeping behaviour out of the hand surface).
//   - PROSE: every other `docs/*.md` (guides, generated reference docs),
//     ingested FULL BODY keyed by filename stem; `docs/README.md` (the
//     onramp) is keyed specially as `"onramp"` since `corpus.ts`'s synthetic
//     id has no matching stem. `corpus.ts`'s hand-authored `PROSE_DOCS` still
//     owns the curated id/title/kind/tags; only the `body` comes from here.
//
// Output `corpus.generated.ts` is an ignored, prepared build input, `--check`-gated by the
// `authoring-corpus-drift` skgate registry gate (sk-jay0.7.133.10), mirroring
// `generate-authoring-reference-docs.ts`. `--prepare` refreshes it quietly;
// `--check` rejects missing/stale bytes without writing them.
//
// Import the validator directly so corpus generation can run before world-author is loaded.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validate_manifest_toml } from "@spellkave/validate-wasm";
import { bindingsVersion, listBindingsDocs } from "../packages/spellkave-author-tools/src/node/bindings-docs.ts";
import { docsPageProblem } from "../packages/spellkave-author-tools/src/docs-answer.ts";
import { SERVED_PAGE_KINDS } from "../packages/spellkave-author-tools/src/docs-front-matter.ts";
import {
	type BindingsDocsFile,
	readSdkPages,
	readServerPages,
	SERVER_VIEWER_DIR,
} from "../packages/spellkave-author-tools/scripts/docs-pages.ts";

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

const DOCS_DIR = "packages/spellkave-world-manifest/docs";
const EXAMPLES_DIR = `${DOCS_DIR}/examples`;
const OUTPUT_PATH = "packages/spellkave-world-manifest/src/corpus.generated.ts";
const PAGES_OUTPUT_PATH = "packages/spellkave-author-tools/src/docs-pages.generated.ts";
// Not prose to ingest as a guide/reference doc: CLAUDE.md/AGENTS.md are
// agent-context (editing conventions for this very directory). `index.md`
// (the generated corpus index, #1968 browsable docs) needs no special-casing
// — its filename stem already matches its PROSE_DOCS id ("index"), same as
// every other prose doc.
const PROSE_EXCLUDED = new Set(["CLAUDE.md", "AGENTS.md", "README.md"]);

interface ExampleSidecar {
	title: string;
	intent: string;
	tags: string[];
}

interface BuiltExample {
	id: string;
	sidecar: ExampleSidecar;
	toml: string;
	expectedDiagnostics: string[];
	/** Full text of the `<id>.md` walkthrough — the served doc body (R1). */
	walkthroughMd: string;
}

/** Discover every example id from its `<id>.toml` source, sorted for determinism. */
function exampleIds(): string[] {
	return readdirSync(EXAMPLES_DIR)
		.filter((f) => f.endsWith(".toml"))
		.map((f) => f.slice(0, -".toml".length))
		.sort();
}

function readSidecar(id: string): ExampleSidecar {
	const path = join(EXAMPLES_DIR, `${id}.meta.json`);
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch (err) {
		throw new Error(`example "${id}": missing or invalid sidecar ${path}: ${(err as Error).message}`);
	}
	const s = parsed as Partial<ExampleSidecar>;
	const ok =
		typeof s.title === "string" &&
		typeof s.intent === "string" &&
		Array.isArray(s.tags) &&
		s.tags.every((t) => typeof t === "string");
	if (!ok) {
		throw new Error(
			`example "${id}": sidecar ${path} must have string title/intent and a string[] tags`,
		);
	}
	return { title: s.title as string, intent: s.intent as string, tags: s.tags as string[] };
}

function readWalkthrough(id: string): string {
	const path = join(EXAMPLES_DIR, `${id}.md`);
	try {
		return readFileSync(path, "utf8");
	} catch {
		throw new Error(`example "${id}": missing walkthrough ${path} (ADR-0047 D-3: every .toml needs a matching .md)`);
	}
}

function build(): BuiltExample[] {
	return exampleIds().map((id) => {
		const toml = readFileSync(join(EXAMPLES_DIR, `${id}.toml`), "utf8");
		const sidecar = readSidecar(id);
		const walkthroughMd = readWalkthrough(id);
		// Snapshot the validator's verdict — never hand-authored (ADR-0047 D-2).
		const expectedDiagnostics = checkedDiagnostics(id, toml);
		return { id, sidecar, toml, expectedDiagnostics, walkthroughMd };
	});
}

/**
 * Discover every non-example prose doc's full body, keyed by filename stem —
 * the guide/reference half of R1's "full prose in the package" (#1968).
 */
function buildProseBodies(): Record<string, string> {
	const bodies: Record<string, string> = {};
	const files = readdirSync(DOCS_DIR)
		.filter((f) => f.endsWith(".md") && !PROSE_EXCLUDED.has(f))
		.sort();
	for (const file of files) {
		const id = file.slice(0, -".md".length);
		bodies[id] = readFileSync(join(DOCS_DIR, file), "utf8");
	}
	// Situational repair sheets (authoring-docs-tool-first-onramp).
	const repairsDir = join(DOCS_DIR, "repairs");
	try {
		const repairFiles = readdirSync(repairsDir)
			.filter((f) => f.endsWith(".md"))
			.sort();
		for (const file of repairFiles) {
			const id = file.slice(0, -".md".length);
			if (bodies[id] !== undefined) {
				throw new Error(
					`repair id "${id}" collides with a top-level docs/${id}.md — rename one of them`,
				);
			}
			bodies[id] = readFileSync(join(repairsDir, file), "utf8");
		}
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
	}
	// Publish every Patternbook page without a runtime docs-directory read.
	for (const file of readdirSync(join(DOCS_DIR, "patterns")).sort()) {
		if (!file.endsWith(".md") || PROSE_EXCLUDED.has(file)) continue;
		const id = file === "index.md" ? "patterns" : `patterns/${file.slice(0, -3)}`;
		if (bodies[id] !== undefined) throw new Error(`duplicate prose id "${id}"`);
		bodies[id] = readFileSync(join(DOCS_DIR, "patterns", file), "utf8");
	}
	return bodies;
}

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
const EMITTED_CLASSIFICATION =
	"// embedded-" +
	"manifest: " +
	JSON.stringify({
		category: "generated_toml_corpus",
		rationale: "generated executable documentation corpus sourced from docs/examples files",
		signatures: ["schema_directive", "schema_shape"],
	});
const EMITTED_SCHEMA_ALLOW = `// ${ALLOW}(embedded-manifest-schema): generated corpus, drift-gated byte-exact against the source TOML it was built from`;
const EMITTED_RAW_SQL_ALLOW_START = `// ${ALLOW}-start(raw-sql): guide prose embedded verbatim from the docs tree; a SQL snippet in here is an example someone typed into a guide, never a subscription call`;
const EMITTED_RAW_SQL_ALLOW_END = `// ${ALLOW}-end(raw-sql)`;

function render(examples: BuiltExample[], proseBodies: Record<string, string>): string {
	const packageGuidePath = "docs/guides/run-and-test/cli-workflows.md";
	const packageGuideMeta = JSON.parse(readFileSync("docs/guides/run-and-test/cli-workflows.meta.json", "utf8")) as ExampleSidecar;
	const packageGuides: import("../packages/spellkave-world-manifest/src/corpus").AuthoringDoc[] = [{
		id: "cli/workflows", title: packageGuideMeta.title, kind: "guide", summary: packageGuideMeta.intent,
		tags: packageGuideMeta.tags, body: readFileSync(packageGuidePath, "utf8"), source_path: packageGuidePath,
	}];
	for (const [id, sourcePath] of [
		["personas/access", "docs/guides/player-and-npc/persona-routes"],
		["player/workflows", "docs/guides/player-and-npc/player-loop"],
	] satisfies [string, string][]) {
		const meta = JSON.parse(readFileSync(`${sourcePath}.meta.json`, "utf8")) as ExampleSidecar & { audience?: unknown };
		if (typeof meta.title !== "string" || typeof meta.intent !== "string" || !Array.isArray(meta.tags) || !meta.tags.every((tag) => typeof tag === "string")) throw new Error(`Invalid guide metadata: ${id}`);
		// Optional readers of the page; absent means author-only.
		const audience = meta.audience;
		if (audience !== undefined && (!Array.isArray(audience) || audience.length === 0 || !audience.every((value) => value === "player" || value === "author"))) throw new Error(`Invalid guide audience: ${id}`);
		packageGuides.push({ id, title: meta.title, kind: "guide", summary: meta.intent, tags: meta.tags,
			...(audience === undefined ? {} : { audience: [...new Set(audience as ("player" | "author")[])] }),
			body: readFileSync(`${sourcePath}.md`, "utf8"), source_path: `${sourcePath}.md` });
	}
	packageGuides.push({
		id: "evidence/auth-56-installed-cli", title: "Installed CLI candidate evidence", kind: "reference",
		summary: "Historical partial installed-candidate capture; exact artifact, assertions, sanitized transcript and pinned text cost.",
		tags: ["evidence", "installed-cli"],
		body: readFileSync("docs/maintainers/installed-cli-evidence.md", "utf8"),
		source_path: "docs/maintainers/installed-cli-evidence.md",
		publication: { content_status: "historical", supported_surfaces: ["cli", "local-mcp"] },
	});
	for (const [id, title, summary] of [
		["evidence/auth-56-hosted-mcp", "Caller MCP guidance evidence", "Versioned native real-caller public guidance capture, independent postconditions and whole-journey cost; no deployed-service claim."],
		["evidence/auth-56-hosted-mcp-transcript", "Historical caller MCP capture", "Identity, assertions and cost for the archived integration run."],
	] satisfies [string, string, string][]) {
		const sourcePath = `packages/spellkave-world-manifest/docs/${id}.md`;
		packageGuides.push({ id, title, kind: "reference", summary,
			tags: ["evidence", "hosted-mcp"],
			body: readFileSync(sourcePath, "utf8"), source_path: sourcePath,
			publication: { content_status: "historical", supported_surfaces: ["cli", "local-mcp", "hosted-mcp", "web"] },
		});
	}
	// Include authored title/summary/tags/publication facts and projection semantics,
	// not only prose. These sources never read the generated digest, avoiding a cycle.
	const metadataSource = readFileSync("packages/spellkave-world-manifest/src/corpus.ts", "utf8");
	const metadataContract = readFileSync("packages/spellkave-tool-contracts/src/docs-metadata.ts", "utf8");
	const generatorSource = readFileSync("scripts/generate-authoring-corpus.ts", "utf8");
	const revision = `sha256:${createHash("sha256").update(JSON.stringify({ examples, proseBodies, metadataSource, metadataContract, generatorSource, packageGuides })).digest("hex")}`;
	const patternDocs = Object.entries(proseBodies)
		.filter(([id]) => id.startsWith("patterns/"))
		.map(([id, body]) => {
			const title = /^# (.+)$/m.exec(body)?.[1];
			if (!title) throw new Error(`${id}: missing page title`);
			const problem = /## Problem\s+([\s\S]*?)(?=\n## |$)/.exec(body)?.[1];
			const summary = (problem ?? title).replace(/\s+/g, " ").trim();
			return { id, title, kind: "guide", summary: summary.length > 180 ? `${summary.slice(0, 179)}…` : summary,
				tags: ["patterns", ...id.slice("patterns/".length).split("-")], body };
		});
	const exampleRows = examples
		.map(
			(e) => `\t{
\t\tid: ${lit(e.id)},
\t\tintent: ${lit(e.sidecar.intent)},
\t\ttags: ${lit(e.sidecar.tags)},
\t\ttoml: ${lit(e.toml)},
\t\texpectedDiagnostics: ${lit(e.expectedDiagnostics)},
\t},`,
		)
		.join("\n");

	const docRows = examples
		.map(
			(e) => `\t{
\t\tid: ${lit(e.id)},
\t\ttitle: ${lit(e.sidecar.title)},
\t\tkind: "example",
\t\tsummary: ${lit(e.sidecar.intent)},
\t\ttags: ${lit(e.sidecar.tags)},
\t\tbody: ${lit(e.walkthroughMd)},
\t},`,
		)
		.join("\n");

	const proseEntries = Object.entries(proseBodies)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([id, body]) => `\t${lit(id)}: ${lit(body)},`)
		.join("\n");

	return `// GENERATED by scripts/generate-authoring-corpus.ts — DO NOT EDIT BY HAND.
${EMITTED_CLASSIFICATION}
// Source of truth: packages/spellkave-world-manifest/docs/** (ADR-0047 D-2, #1968).
// Regenerate: npx tsx scripts/generate-authoring-corpus.ts
// CI guard: the \`authoring-corpus-drift\` skgate registry gate (runs this with --check).
// \`expectedDiagnostics\` is a snapshot of the wasm validator over each .toml; it
// is regenerated, never hand-edited, when a validator code/message changes.
${EMITTED_SCHEMA_ALLOW}
import type { AuthoringDoc, AuthoringExample } from ${lit("./corpus")};

// Content identity, independent of a checkout or an assumed server version.
export const GENERATED_CORPUS_REVISION = ${lit(revision)};

export const GENERATED_EXAMPLES: AuthoringExample[] = [
${exampleRows}
];

export const GENERATED_EXAMPLE_DOCS: AuthoringDoc[] = [
${docRows}
];

// Individual Patternbook pages: title and problem summary derive from source.
export const GENERATED_PATTERN_DOCS: AuthoringDoc[] = ${lit(patternDocs)};

// Build-time projection; source prose remains owned by each product package.
export const GENERATED_PACKAGE_GUIDES: AuthoringDoc[] = ${lit(packageGuides)};

// Full prose bodies for every guide/reference doc, keyed by filename stem
// (\`onramp\` = README.md). \`corpus.ts\`'s hand-authored PROSE_DOCS supplies the
// curated id/title/kind/tags; the body always comes from here (R1 — the
// package is self-contained, no repo-checkout read needed).
${EMITTED_RAW_SQL_ALLOW_START}
export const GENERATED_PROSE_BODIES: Record<string, string> = {
${proseEntries}
};
${EMITTED_RAW_SQL_ALLOW_END}
`;
}

/** The package's docs/client tree, paths relative to docs/client, and its version. */
async function bindingsClientDocs(): Promise<{ version: string; files: BindingsDocsFile[] }> {
	const files = (await listBindingsDocs("client")).map((file) => ({
		path: file.path.slice("client/".length),
		text: file.text,
	}));
	return { version: bindingsVersion(), files };
}

/** The index module of front-matter pages: server topic pages and SDK tool pages. */
function renderPages(legacyRevision: string, client: BindingsDocsFile[], version: string): string {
	const pages = [...readServerPages(client, version), ...readSdkPages()];
	const revision = `sha256:${createHash("sha256")
		.update(JSON.stringify({
			legacyRevision,
			pages,
			// Unverified marking and serving semantics change what a caller reads.
			sources: [
				"packages/spellkave-author-tools/scripts/docs-pages.ts",
				"packages/spellkave-author-tools/src/docs-front-matter.ts",
				"packages/spellkave-author-tools/src/docs-verification.ts",
				"packages/spellkave-author-tools/src/docs-corpus.ts",
			].map((path) => readFileSync(path, "utf8")),
		}))
		.digest("hex")}`;
	return `// GENERATED by scripts/generate-authoring-corpus.ts — DO NOT EDIT BY HAND.
// embedded-manifest: {"category":"generated_toml_corpus","rationale":"generated docs index; server topic pages carry their example manifests verbatim from the pinned package"}
// Sources: server topic pages in @spellkave/bindings docs/client/topics and the
// SDK tool pages in packages/spellkave-author-tools/docs, each with front matter.
${EMITTED_RAW_SQL_ALLOW_START}
import type { DocsPageRecord } from "./docs-front-matter";

// Content identity of the whole served corpus, including the legacy half.
export const DOCS_CORPUS_REVISION = ${lit(revision)};

export const DOCS_PAGES: DocsPageRecord[] = ${lit(pages)};
${EMITTED_RAW_SQL_ALLOW_END}
`;
}

/**
 * The viewer shows the package's docs/client tree from an ignored folder. Each
 * page names the package and version it comes from; the text is otherwise unchanged.
 */
function writeServerViewerPages(version: string, client: BindingsDocsFile[]): void {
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

async function main(): Promise<void> {
	const check = process.argv.includes("--check");
	const prepare = process.argv.includes("--prepare");
	if (check && process.argv.includes("--update-diagnostics")) {
		throw new Error("--check cannot update diagnostics");
	}
	const examples = build();
	const proseBodies = buildProseBodies();
	// Served ids stay plain and short (titles of these older pages are checked
	// by a corpus test, for the pages an index lists).
	for (const id of [...examples.map((example) => example.id), ...Object.keys(proseBodies)]) {
		const problem = docsPageProblem({ id, title: "" }, SERVED_PAGE_KINDS);
		if (problem) throw new Error(`packaged docs page ${id}: ${problem}`);
	}
	const content = render(examples, proseBodies);
	const legacyRevision = /GENERATED_CORPUS_REVISION = "([^"]+)"/.exec(content)?.[1] ?? "";
	const client = await bindingsClientDocs();
	const outputs = new Map([
		[OUTPUT_PATH, content],
		[PAGES_OUTPUT_PATH, renderPages(legacyRevision, client.files, client.version)],
	]);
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
	if (!prepare) console.log(`[authoring-corpus] wrote ${OUTPUT_PATH} and ${PAGES_OUTPUT_PATH}`);
}

await main();
