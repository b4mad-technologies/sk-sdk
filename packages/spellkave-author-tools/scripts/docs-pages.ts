// Builds the front-matter half of the docs index at prepare time. Sources: the
// server's client pages from the pinned bindings package, the language
// reference pages of @spellkave/validate-wasm, and every SDK page. Front matter
// is supplemented by derived source dates and package facts. The output is an ignored module,
// so author-tools stays browser-safe and reads no files at run time.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { checkServedPage, type DocsPageRecord, parseDocsPage } from "../src/docs-front-matter.ts";
import { maintainerRecordPages } from "../../../scripts/lib/docs-maintainer-records.ts";
import { TEST_BACKED_DOCS } from "../src/docs-verification.ts";

export {
	type BindingsDocsFile,
	LANGUAGE_VIEWER_DIR,
	languageReferencePages,
	readServerPages,
	SERVER_VIEWER_DIR,
} from "../src/docs-front-matter.ts";

/** The tool pages. */
export const SDK_DOCS_DIR = "packages/spellkave-author-tools/docs";
/** Authoring pages not yet verified or moved: concepts, repairs, patterns, worked examples. */
export const MANIFEST_DOCS_DIR = "packages/spellkave-world-manifest/docs";
/** Guides elsewhere in the repository that are also index pages, with their ids. */
const SDK_EXTRA_PAGES: ReadonlyMap<string, string> = new Map([
	["docs/cli/configure.md", "cli/configure"],
	["docs/cli-plugin/index.md", "cli/plugins"],
	["docs/guides/run-and-test/first-life.md", "first-life"],
	["docs/guides/run-and-test/first-world.md", "first-world"],
	["docs/guides/run-and-test/first-meal.md", "first-meal"],
	["docs/guides/run-and-test/currents.md", "currents"],
	["docs/guides/run-and-test/food-particles.md", "food-particles"],
	["docs/guides/run-and-test/sensing.md", "sensing"],
	["docs/guides/run-and-test/harm-and-shelter.md", "harm-and-shelter"],
	["docs/guides/run-and-test/cli-workflows.md", "cli/workflows"],
	["docs/guides/run-and-test/pi-roles.md", "agents"],
	["docs/guides/player-and-npc/persona-routes.md", "personas/access"],
	["docs/guides/player-and-npc/player-loop.md", "player/workflows"],
]);
/** Files in the page folders that are not index pages. */
const NOT_PAGES = new Set([`${SDK_DOCS_DIR}/authority-surface-matrix.md`, ...maintainerRecordPages]);

/**
 * A page's id: its path under the page folder without `.md`, except that
 * repairs and worked examples go by their file name, the tool-page README is
 * `onramp` and the pattern book's index is `patterns`.
 */
export function sdkPageId(path: string): string {
	const extra = SDK_EXTRA_PAGES.get(path);
	if (extra) return extra;
	if (path === `${SDK_DOCS_DIR}/README.md`) return "onramp";
	if (path === `${MANIFEST_DOCS_DIR}/patterns/index.md`) return "patterns";
	const stem = path.slice(0, -".md".length);
	if (stem.startsWith(`${MANIFEST_DOCS_DIR}/`)) {
		const relative = stem.slice(MANIFEST_DOCS_DIR.length + 1);
		return relative.startsWith("repairs/") || relative.startsWith("examples/") ? posix.basename(relative) : relative;
	}
	return posix.basename(stem);
}

function markdownFiles(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".md"))
		.map((file) => `${dir}/${file.split("\\").join("/")}`)
		.filter((path) => !NOT_PAGES.has(path));
}

let warnedSourceMetadata = false;
function missingSourceMetadata(): void {
	if (warnedSourceMetadata) return;
	warnedSourceMetadata = true;
	console.warn("[authoring-corpus] Source metadata unavailable: SDK dates or package provenance are omitted where unavailable.");
}

/** A shallow boundary cannot establish when each page last changed. */
function hasCompleteHistory(): boolean {
	const result = spawnSync("git", ["rev-parse", "--is-shallow-repository"], { encoding: "utf8" });
	if (result.status === 0 && result.stdout.trim() === "false") return true;
	missingSourceMetadata();
	return false;
}

/** Source commit time in UTC, never a build clock or an installed runtime git lookup. */
export function sdkPageUpdated(path: string, cwd?: string): string | undefined {
	const result = spawnSync("git", ["log", "-1", "--format=%cI", "--", path], { encoding: "utf8", ...(cwd === undefined ? {} : { cwd }) });
	const date = result.status === 0 ? result.stdout.trim() : "";
	// UTC, like the page-history check: a commit just after local midnight
	// would otherwise carry a different day than the check expects.
	if (date && Number.isFinite(Date.parse(date))) return new Date(date).toISOString();
	missingSourceMetadata();
	return undefined;
}

/** Missing source manifests do not prevent source-archive builds. */
function sdkPageProvenance(path: string): DocsPageRecord["provenance"] {
	const root = path.startsWith("packages/") ? path.split("/").slice(0, 2).join("/") : ".";
	try {
		const manifest = JSON.parse(readFileSync(`${root}/package.json`, "utf8")) as { name?: string; version?: string };
		if (typeof manifest.name === "string" && manifest.name.trim() && typeof manifest.version === "string" && manifest.version.trim()) {
			return { package: manifest.name, version: manifest.version, path: root === "." ? path : path.slice(root.length + 1) };
		}
	} catch {
		// Package ownership cannot be inferred honestly from a missing manifest.
	}
	missingSourceMetadata();
	return undefined;
}

/**
 * Read every SDK page; a page without valid front matter fails the build. A
 * worked example whose id matches a concept page merges into it: the concept
 * keeps its body and metadata, and gains the manifest and the walkthrough.
 */
export function readSdkPages(
	diagnostics: (id: string, toml: string) => string[],
	read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): DocsPageRecord[] {
	const history = hasCompleteHistory();
	const paths = [...markdownFiles(SDK_DOCS_DIR), ...markdownFiles(MANIFEST_DOCS_DIR), ...SDK_EXTRA_PAGES.keys()].sort();
	const pages = paths.map((path) => {
		const { meta, body } = parseDocsPage(read(path), path, "sdk");
		const updated = history ? sdkPageUpdated(path) : undefined;
		const provenance = sdkPageProvenance(path);
		const record: DocsPageRecord = {
			id: sdkPageId(path), source: "sdk", source_path: path, meta, body,
			...(updated ? { updated } : {}), ...(provenance ? { provenance } : {}),
		};
		if (meta.example) {
			record.toml = read(posix.join(posix.dirname(path), meta.example));
			record.expectedDiagnostics = diagnostics(record.id, record.toml);
			record.intent = meta.summary;
		}
		return record;
	});
	const isWalkthrough = (page: DocsPageRecord) => page.source_path.startsWith(`${MANIFEST_DOCS_DIR}/examples/`);
	const concepts = new Map(pages.filter((page) => !isWalkthrough(page)).map((page) => [page.id, page]));
	const out: DocsPageRecord[] = [];
	for (const page of pages) {
		const concept = isWalkthrough(page) ? concepts.get(page.id) : undefined;
		if (!concept) {
			out.push(page);
			continue;
		}
		concept.toml = page.toml;
		concept.expectedDiagnostics = page.expectedDiagnostics;
		concept.walkthrough = page.body;
		concept.intent = page.intent;
		concept.meta = { ...concept.meta, tags: [...new Set([...concept.meta.tags, ...page.meta.tags])] };
	}
	const seen = new Set<string>();
	for (const page of out) {
		// An unverified page (see servedDoc in docs-served.ts) is never
		// listed, so only its id must hold; a listable page's title too.
		const listable = page.toml !== undefined || page.meta.content_status !== undefined || page.id === "tool-reference" || TEST_BACKED_DOCS[page.id] !== undefined;
		checkServedPage(page.id, listable ? page.meta.title : "", page.source_path);
		if (seen.has(page.id)) throw new Error(`two SDK pages have the id '${page.id}'`);
		seen.add(page.id);
	}
	return out;
}
