// Page metadata lives in each page's front matter. The format is defined by the
// server's topic pages: a strict YAML subset where every line is
// `key: "text"`, `key: [a, b]` or `key: word`. Server pages may use only the
// server keys; SDK pages may also use the SDK-only keys below.
import type { DocsAudience, DocsMetadata } from "@spellkave/world-model/docs-metadata";
import { docsPageProblem } from "./docs-answer.ts";

/** The viewer shows the bindings package's docs/client tree here; ignored, never committed. */
export const SERVER_VIEWER_DIR = "docs/server/client";

/** Page kinds a server topic page may declare. */
export const SERVER_PAGE_KINDS = ["overview", "recipe", "pattern", "repair", "guide"] as const;
/** SDK pages may also be tutorials or reference pages (reference is never a search hit). */
export const SDK_PAGE_KINDS = [...SERVER_PAGE_KINDS, "tutorial", "reference"] as const;
export type DocsPageKind = (typeof SDK_PAGE_KINDS)[number];
/** Every kind a served page can have, including the worked-example pages. */
export const SERVED_PAGE_KINDS: readonly string[] = [...SDK_PAGE_KINDS, "example"];

/** Fail the docs build when a page's id or title breaks the served-page rule. */
export function checkServedPage(id: string, title: string, where: string): void {
	const problem = docsPageProblem({ id, title }, SERVED_PAGE_KINDS);
	if (problem) throw new Error(`${where}: ${problem}`);
}

export type DocsPageSource = "server" | "sdk";

export interface DocsFrontMatter {
	title: string;
	summary: string;
	kind: DocsPageKind;
	tags: string[];
	audience: DocsAudience[];
	/** Path of a `.toml` manifest relative to the page. */
	example?: string;
	/** SDK only: publication facts that differ from the defaults. */
	content_status?: Exclude<DocsMetadata["content_status"], "unverified" | "implemented">;
	supported_surfaces?: string[];
	/** SDK only: tutorial keys, passed through to the tutorial check unread. */
	tutorial?: Record<string, string | string[]>;
}

/** One page as the index build stores it (see scripts/docs-pages.ts). */
export interface DocsPageRecord {
	id: string;
	source: DocsPageSource;
	/** Repository-relative path the viewer serves the page at. */
	source_path: string;
	meta: DocsFrontMatter;
	body: string;
	/** Text of the page's `example` manifest, when it names one. */
	toml?: string;
}

const SERVER_KEYS = new Set(["title", "summary", "kind", "tags", "audience", "example"]);
const SDK_KEYS = new Set([...SERVER_KEYS, "content_status", "supported_surfaces"]);
const AUDIENCES: readonly string[] = ["player", "author"];
const CONTENT_STATUSES: readonly string[] = ["planned", "historical"];
const WORD = /^[A-Za-z0-9][A-Za-z0-9_./-]*$/;

type Value = string | string[];

function parseValue(raw: string, where: string, plainText: boolean): Value {
	if (raw.startsWith('"')) {
		if (raw.length < 2 || !raw.endsWith('"')) throw new Error(`${where}: unterminated string`);
		const inner = raw.slice(1, -1);
		// Only \" and \\ are escapes; any other backslash or a bare quote is refused.
		if (!/^(?:[^"\\]|\\["\\])*$/.test(inner)) throw new Error(`${where}: bad escape or unescaped quote in string`);
		return inner.replace(/\\(["\\])/g, "$1");
	}
	if (raw.startsWith("[")) {
		if (!raw.endsWith("]")) throw new Error(`${where}: unterminated list`);
		const inner = raw.slice(1, -1).trim();
		if (!inner) return [];
		return inner.split(",").map((item) => {
			const word = item.trim();
			if (!WORD.test(word)) throw new Error(`${where}: list item "${word}" is not a bare word`);
			return word;
		});
	}
	// SDK tutorial keys are read by the tutorial check, which takes plain text.
	if (plainText) return raw;
	if (!WORD.test(raw)) throw new Error(`${where}: "${raw}" must be "text", [a, b] or a bare word`);
	return raw;
}

/**
 * Split a page into its raw front matter fields and the Markdown body after it.
 * Line ends may be CRLF; the body comes back with LF line ends.
 */
export function splitFrontMatter(page: string, where: string): { fields: Map<string, Value>; body: string } | undefined {
	const text = page.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
	if (!text.startsWith("---\n")) return undefined;
	// The closing --- ends its line, or the file.
	const close = /\n---(?:\n|$)/.exec(text.slice(3));
	if (!close) throw new Error(`${where}: front matter is not closed with ---`);
	const end = close.index + 3;
	const fields = new Map<string, Value>();
	for (const line of text.slice(4, end).split("\n")) {
		if (!line.trim()) continue;
		const match = /^([a-z][a-z0-9_]*): (.+)$/.exec(line);
		if (!match) throw new Error(`${where}: front matter line "${line}" is not key: value`);
		const [, key, raw] = match as unknown as [string, string, string];
		if (fields.has(key)) throw new Error(`${where}: duplicate front matter key "${key}"`);
		fields.set(key, parseValue(raw.trim(), `${where}: ${key}`, key.startsWith("tutorial_")));
	}
	return { fields, body: text.slice(end + close[0].length).replace(/^\n+/, "") };
}

function text(fields: Map<string, Value>, key: string, where: string): string {
	const value = fields.get(key);
	if (typeof value !== "string" || !value.trim()) throw new Error(`${where}: "${key}" must be non-empty text`);
	return value;
}

function list(fields: Map<string, Value>, key: string, where: string): string[] {
	const value = fields.get(key);
	if (value === undefined) return [];
	return typeof value === "string" ? [value] : value;
}

/**
 * Read and check one page's front matter. Server pages must carry exactly the
 * server format; SDK pages may also use `kind: tutorial`, `kind: reference`,
 * `tutorial_*` keys and the publication keys. Errors name the page.
 */
export function parseDocsPage(
	page: string,
	where: string,
	source: DocsPageSource,
): { meta: DocsFrontMatter; body: string } {
	const split = splitFrontMatter(page, where);
	if (!split) throw new Error(`${where}: page has no front matter`);
	const { fields, body } = split;
	const tutorial: Record<string, Value> = {};
	for (const [key, value] of fields) {
		if (source === "sdk" && key.startsWith("tutorial_")) {
			tutorial[key] = value;
			continue;
		}
		if (!(source === "server" ? SERVER_KEYS : SDK_KEYS).has(key)) {
			throw new Error(`${where}: unknown front matter key "${key}"`);
		}
	}
	const kind = text(fields, "kind", where);
	const kinds: readonly string[] = source === "server" ? SERVER_PAGE_KINDS : SDK_PAGE_KINDS;
	if (!kinds.includes(kind)) throw new Error(`${where}: kind "${kind}" is not one of ${kinds.join(", ")}`);
	if (Object.keys(tutorial).length > 0 && kind !== "tutorial") {
		throw new Error(`${where}: tutorial_* keys need kind: tutorial`);
	}
	const audience = list(fields, "audience", where);
	if (audience.length === 0 || !audience.every((value) => AUDIENCES.includes(value))) {
		throw new Error(`${where}: audience must name author and/or player`);
	}
	const example = fields.get("example");
	if (example !== undefined && (typeof example !== "string" || !example.endsWith(".toml"))) {
		throw new Error(`${where}: example must be the relative path of a .toml file`);
	}
	const status = fields.get("content_status");
	if (status !== undefined && (typeof status !== "string" || !CONTENT_STATUSES.includes(status))) {
		throw new Error(`${where}: content_status must be planned or historical`);
	}
	const surfaces = list(fields, "supported_surfaces", where);
	if (fields.has("tags") && !Array.isArray(fields.get("tags"))) throw new Error(`${where}: tags must be an inline list [a, b]`);
	return {
		meta: {
			title: text(fields, "title", where),
			summary: text(fields, "summary", where),
			kind: kind as DocsPageKind,
			tags: list(fields, "tags", where),
			audience: [...new Set(audience)] as DocsAudience[],
			...(typeof example === "string" ? { example } : {}),
			...(typeof status === "string" ? { content_status: status as DocsFrontMatter["content_status"] } : {}),
			...(surfaces.length ? { supported_surfaces: surfaces } : {}),
			...(Object.keys(tutorial).length ? { tutorial } : {}),
		},
		body,
	};
}

/** A file of the bindings package's docs tree, path relative to its `docs/<prefix>/`. */
export interface BindingsDocsFile {
	path: string;
	text: string;
}

/**
 * The server's topic pages from the package's docs/client tree. Ids are the
 * page path under docs/client without `.md`, e.g. `topics/first-place`.
 */
export function readServerPages(client: readonly BindingsDocsFile[], version = "unknown"): DocsPageRecord[] {
	const byPath = new Map(client.map((file) => [file.path, file.text]));
	return client
		.filter((file) => file.path.startsWith("topics/") && file.path.endsWith(".md") && !file.path.startsWith("topics/examples/"))
		.sort((a, b) => a.path.localeCompare(b.path))
		.map((file) => {
			// A broken page names its path and the bindings version that shipped it.
			const where = `server page docs/client/${file.path} (bindings package ${version})`;
			const { meta, body } = parseDocsPage(file.text, where, "server");
			checkServedPage(file.path.slice(0, -".md".length), meta.title, where);
			const record: DocsPageRecord = {
				id: file.path.slice(0, -".md".length),
				source: "server",
				source_path: `${SERVER_VIEWER_DIR}/${file.path}`,
				meta,
				body,
			};
			if (meta.example) {
				const toml = byPath.get(joinPath(file.path, meta.example));
				if (toml === undefined) throw new Error(`${where}: example ${meta.example} is not in the package`);
				record.toml = toml;
			}
			return record;
		});
}

/** `example` is relative to its page; resolve `.` and `..` without a Node import. */
function joinPath(page: string, relative: string): string {
	const parts = page.split("/").slice(0, -1);
	for (const part of relative.split("/")) {
		if (part === "..") parts.pop();
		else if (part && part !== ".") parts.push(part);
	}
	return parts.join("/");
}
