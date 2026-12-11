// Builds the front-matter half of the docs index at prepare time. Two sources:
// the server's topic pages from the pinned bindings package, and the SDK tool
// pages in packages/spellkave-author-tools/docs. Each page's front matter is
// its only metadata. The output is an ignored module, so author-tools stays
// browser-safe and reads no files at run time.
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { type DocsPageRecord, parseDocsPage, splitFrontMatter } from "../src/docs-front-matter.ts";

export {
	type BindingsDocsFile,
	readServerPages,
	SERVER_VIEWER_DIR,
} from "../src/docs-front-matter.ts";

export const SDK_DOCS_DIR = "packages/spellkave-author-tools/docs";
/** SDK pages outside the tool-page folder that carry front matter. */
export const SDK_EXTRA_PAGES: readonly string[] = ["docs/guides/run-and-test/first-world.md"];
/** Generated pages in the tool-page folder that are not index pages. */
const SDK_NOT_PAGES = new Set(["authority-surface-matrix.md"]);

function sdkId(path: string): string {
	const name = posix.basename(path, ".md");
	return name === "README" ? "onramp" : name;
}

/** Read every SDK tool page; a page without valid front matter fails the build. */
export function readSdkPages(read: (path: string) => string = (path) => readFileSync(path, "utf8")): DocsPageRecord[] {
	const files = readdirSync(SDK_DOCS_DIR)
		.filter((file) => file.endsWith(".md") && !SDK_NOT_PAGES.has(file))
		.map((file) => `${SDK_DOCS_DIR}/${file}`);
	return [...files, ...SDK_EXTRA_PAGES].sort().map((path) => {
		const { meta, body } = parseDocsPage(read(path), path, "sdk");
		const record: DocsPageRecord = { id: sdkId(path), source: "sdk", source_path: path, meta, body };
		if (meta.example) record.toml = read(posix.join(posix.dirname(path), meta.example));
		return record;
	});
}

/** True when a Markdown file starts with front matter. */
export function hasFrontMatter(text: string, where: string): boolean {
	return splitFrontMatter(text, where) !== undefined;
}
