// The size-bounded parts of a `spellkave_docs` answer: how big an answer is as a
// host sends it, the index and hit lines, the listing that degrades as the
// corpus grows, cutting a long section into parts, and a page outline. Pure
// functions over plain data, so tests can feed them synthetic corpora.

import { docsCallSyntax, type CallStyle } from "./call-style.ts";
import type { DocsMetadata } from "@spellkave/world-model/docs-metadata";

/** Characters an index, hit list or unknown-id answer may take, as a host sends it. */
export const DOCS_LIST_ENVELOPE_CHARS = 6000;
/** Characters a default page fetch (no `section`, no `full`) may take, as a host sends it. */
export const DOC_FETCH_ENVELOPE_CHARS = 4000;
/** A section text longer than this comes back in parts unless `full` is set. */
export const DOC_SECTION_CHARS = 8000;
/** Most hits one query returns. */
export const DOCS_QUERY_LIMIT_MAX = 10;
/** A page summary on an index or hit line is cut to this many characters. */
export const DOCS_LINE_SUMMARY_CHARS = 90;
/** Caller text (an id, query, section or path) is echoed cut to this many characters. */
export const DOCS_ECHO_CHARS = 80;
/** The section name that opens a page's worked example (its TOML manifest). */
export const WORKED_EXAMPLE_SECTION = "Worked example";
/** Section names an outline lists, at most this many characters. */
export const OUTLINE_SECTIONS_CHARS = 1500;

/** A page id: lowercase letters and digits in runs joined by '-' or '/'. */
export const DOCS_ID_PATTERN = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/;
/** Longest page id. */
export const DOCS_ID_CHARS = 80;
/** Longest page title. */
export const DOCS_TITLE_CHARS = 120;

/**
 * Why a page cannot be served, or undefined. The docs build applies it to
 * every page, so ids and titles stay short and plain: an id is a valid
 * `doc_paths` value that selects only itself and its folder.
 */
export function docsPageProblem(page: { id: string; title: string }, kinds: readonly string[]): string | undefined {
	if (!DOCS_ID_PATTERN.test(page.id)) return `id "${cutLine(page.id, DOCS_ECHO_CHARS)}" must be lowercase letters and digits joined by '-' or '/'`;
	if (page.id.length > DOCS_ID_CHARS) return `id is ${page.id.length} characters, at most ${DOCS_ID_CHARS}`;
	if (kinds.includes(page.id)) return `id "${page.id}" is a page kind, which doc_paths reads as every page of that kind`;
	if (page.title.length > DOCS_TITLE_CHARS) return `title is ${page.title.length} characters, at most ${DOCS_TITLE_CHARS}`;
	return undefined;
}

/** `text` with `extra` inserted right after the first occurrence of `part`; no replacement patterns. */
export function insertAfter(text: string, part: string, extra: string): string {
	const at = text.indexOf(part);
	if (at === -1) return text;
	const end = at + part.length;
	return `${text.slice(0, end).trimEnd()}\n\n${extra}\n\n${text.slice(end)}`;
}

/** A docs answer before transport: the text a model reads and the structure beside it. */
export interface DocsAnswer<T> {
	text: string;
	details: T;
}

/**
 * Size of a tool answer as hosts send it: the JSON of the MCP result
 * (`content`, `structuredContent`, `isError`), in UTF-16 code units like
 * `String.length`. The Pi result (`content`, `details`) is never larger.
 */
export function docsEnvelopeChars(answer: { text: string; details: unknown }): number {
	return JSON.stringify({
		content: [{ type: "text", text: answer.text }],
		structuredContent: answer.details,
		isError: false,
	}).length;
}

/** Cut `text` to at most `chars` UTF-16 units without splitting a surrogate pair. */
function cutUnits(text: string, chars: number): string {
	if (text.length <= chars) return text;
	let end = Math.max(0, chars);
	const last = text.charCodeAt(end - 1);
	if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
	return text.slice(0, end);
}

/** One line of text: whitespace runs become one space, '|' becomes '/'. */
export function flatText(text: string): string {
	return text.replace(/\s+/g, " ").replace(/\|/g, "/").trim();
}

/** `text` flattened and cut to `chars`, with '…' when cut. */
export function cutLine(text: string, chars: number): string {
	const flat = flatText(text);
	return flat.length <= chars ? flat : `${cutUnits(flat, chars - 1).trimEnd()}…`;
}

/** Caller text as an answer quotes it: one line of at most {@link DOCS_ECHO_CHARS}. */
export function echo(text: string): string {
	return cutLine(text, DOCS_ECHO_CHARS);
}

/** One page as an index or hit line sees it. */
export interface DocsIndexPage {
	id: string;
	title: string;
	kind: string;
	summary: string;
	quality?: DocsMetadata["quality"];
}

/** One word for a page whose quality is not verified. */
export function docsQualityLabel(doc: Pick<DocsIndexPage, "quality">): string {
	return doc.quality && doc.quality !== "tested" && doc.quality !== "origin" ? ` | ${doc.quality}` : "";
}

/** One index or hit line: `id | title | kind | summary`, each cell one line without '|'. */
export function docsLine(doc: DocsIndexPage, summaryChars = DOCS_LINE_SUMMARY_CHARS): string {
	return `${flatText(doc.id)} | ${cutLine(doc.title, DOCS_TITLE_CHARS)} | ${flatText(doc.kind)} | ${cutLine(doc.summary, summaryChars)}${docsQualityLabel(doc)}`;
}

/**
 * Pages one `doc_paths` list selects: an exact id, a folder ending in '/', a
 * prefix ending in '*' (the groups a large index names), or a kind.
 */
export function selectDocsPages<T extends { id: string; kind: string }>(pages: readonly T[], docPaths: readonly string[]): T[] {
	return pages.filter((page) =>
		docPaths.some(
			(path) =>
				page.id === path ||
				page.kind === path ||
				(path.endsWith("/") && page.id.startsWith(path)) ||
				(path.endsWith("*") && page.id.startsWith(path.slice(0, -1))),
		),
	);
}

/** The id prefix every page of a one-path `doc_paths` selection shares: a folder or a '*' prefix. */
export function docsPathBase(docPaths: readonly string[]): string {
	const only = docPaths.length === 1 ? (docPaths[0] ?? "") : "";
	return only.endsWith("*") ? only.slice(0, -1) : only.endsWith("/") ? only : "";
}

/**
 * How much an index answer could show, best first: whole lines; lines with the
 * summary cut to one common length; `id | title`; the ids alone; groups of
 * pages by id prefix, each listed by a second call with `doc_paths`; or, as a
 * last guard when nothing else fits, only the page count.
 */
export type DocsIndexForm = "full" | "short" | "titles" | "ids" | "groups" | "count";

/** Details of an index answer: which form it took and how many pages there are. */
export interface DocsIndexDetails {
	metadata?: DocsMetadata;
	/** The ids listed in the text, in order; none in the `groups` form. */
	ids: string[];
	/** In the `groups` form: the `doc_paths` value of each group line, in order. */
	groups?: string[];
	index_form: DocsIndexForm;
	/** Pages in the index (or in the `doc_paths` selection). */
	total: number;
}

/** Shortest common summary the `short` form uses before it falls back to titles. */
const SHORT_SUMMARY_MIN_CHARS = 20;
/** An example title on a group line is cut to this many characters. */
const GROUP_EXAMPLE_CHARS = 40;

/** One group of a `groups` answer: its `doc_paths` selector and its pages. */
interface DocsGroup {
	selector: string;
	pages: DocsIndexPage[];
}

function push(groups: Map<string, DocsIndexPage[]>, key: string, page: DocsIndexPage): void {
	const members = groups.get(key);
	if (members) members.push(page);
	else groups.set(key, [page]);
}

/**
 * Split pages that all start with `base` into groups, preferring folder
 * boundaries: first by the next folder (or the page itself), and only when that
 * yields more groups than `most`, by the next character, giving `base<c>*`.
 * One group holding every page is not a split: the base moves past it.
 */
function splitGroups(pages: readonly DocsIndexPage[], base: string, most: number): DocsGroup[] {
	for (let start = base; ; ) {
		const byFolder = new Map<string, DocsIndexPage[]>();
		for (const page of pages) {
			const rest = page.id.slice(start.length);
			const slash = rest.indexOf("/");
			const key = slash === -1 ? page.id : start + rest.slice(0, slash + 1);
			push(byFolder, key, page);
		}
		const folders = [...byFolder];
		if (folders.length > 1 && folders.length <= most) {
			return folders.map(([key, group]) => ({ selector: key, pages: group }));
		}
		if (folders.length === 1) {
			const [key] = folders[0] as [string, DocsIndexPage[]];
			if (key.endsWith("/") && key !== start) {
				start = key;
				continue;
			}
		}
		// By the next character: an id equal to the base is its own group.
		const byChar = new Map<string, DocsIndexPage[]>();
		for (const page of pages) {
			const next = page.id.slice(start.length, start.length + 1);
			const key = next === "" ? page.id : `${start}${next}*`;
			push(byChar, key, page);
		}
		if (byChar.size === 1) {
			const [key] = [...byChar.keys()] as [string];
			if (key.endsWith("*")) {
				start = key.slice(0, -1);
				continue;
			}
		}
		return refineGroups(
			[...byChar].map(([key, group]) => ({ selector: key, pages: group })),
			most,
		);
	}
}

/** Room an answer keeps for its head, metadata and the caller's echo. */
const LISTING_OVERHEAD_CHARS = 1200;

/** Whether a group's pages fit one `ids` listing (each id in the text and in `ids`). */
function listable(pages: readonly DocsIndexPage[]): boolean {
	const chars = pages.reduce((sum, page) => sum + JSON.stringify(page.id).length * 2 + 2, 0);
	return chars + LISTING_OVERHEAD_CHARS <= DOCS_LIST_ENVELOPE_CHARS;
}

/**
 * Split the largest group that does not fit one listing by its next
 * character, while the answer has room for more group lines, so that one more
 * call lists as many pages as possible.
 */
function refineGroups(groups: DocsGroup[], most: number): DocsGroup[] {
	let current = groups;
	for (;;) {
		const open = current
			.filter((group) => group.selector.endsWith("*") && group.pages.length > 1 && !listable(group.pages))
			.sort((a, b) => b.pages.length - a.pages.length)[0];
		if (open === undefined) return current;
		const base = open.selector.slice(0, -1);
		const children = new Map<string, DocsIndexPage[]>();
		for (const page of open.pages) {
			const next = page.id.slice(base.length, base.length + 1);
			const key = next === "" ? page.id : `${base}${next}*`;
			push(children, key, page);
		}
		if (current.length - 1 + children.size > most) return current;
		const at = current.indexOf(open);
		current = [
			...current.slice(0, at),
			...[...children].map(([key, members]) => ({ selector: key, pages: members })),
			...current.slice(at + 1),
		];
	}
}

/**
 * Index answer for a page list within {@link DOCS_LIST_ENVELOPE_CHARS}: the best
 * form that fits, named in `details.index_form`. It degrades instead of
 * failing, so a larger corpus never breaks the answer; in the `groups` form
 * each group is listed again with `doc_paths` and its selector, and every group
 * is smaller than the list it splits. When nothing fits, the `count` form says
 * only how many pages there are and that search finds them.
 *
 * Work is linear in the page count n for a bounded id length L (at most
 * {@link DOCS_ID_CHARS} for served pages): about 25 renderings of at most n
 * lines, and group splits of O(n·L) each, at most 9 of them.
 */
export function docsIndexAnswer<E extends object = Record<never, never>>(
	pages: readonly DocsIndexPage[],
	options: {
		callStyle?: CallStyle;
		/** Words before the head line, e.g. `Unknown doc "x".` */
		lead?: string;
		/** A line above everything, e.g. the version-mismatch line; counted in the size. */
		preface?: string;
		metadata?: DocsMetadata;
		extra?: E;
		/** Prefix every page id shares, e.g. the folder `doc_paths` selected. */
		base?: string;
		/** List selected group members individually instead of summarizing their quality. */
		listMembers?: boolean;
	} = {},
): DocsAnswer<E & DocsIndexDetails> {
	const syntax = docsCallSyntax(options.callStyle);
	const total = pages.length;
	const qualityGroups = new Map<string, number>();
	if (!options.listMembers) {
		for (const page of pages.filter((page) => docsQualityLabel(page))) {
			const directory = page.id.includes("/") ? page.id.slice(0, page.id.lastIndexOf("/") + 1) : "*";
			const key = `${directory} | ${page.quality}`;
			qualityGroups.set(key, (qualityGroups.get(key) ?? 0) + 1);
		}
		pages = pages.filter((page) => !docsQualityLabel(page));
	}
	const qualityLines = [...qualityGroups].sort(([a], [b]) => a.localeCompare(b)).map(([key, count]) => {
		const [directory, quality] = key.split(" | ");
		return `${directory} | ${count} | ${quality}`;
	});
	const exampleDirectory = qualityGroups.keys().next().value?.split(" | ")[0] ?? "*";
	const footer = qualityLines.length
		? [`List group members with ${syntax.paths}, e.g. ${syntax.group(exampleDirectory)} (all qualities in that directory); or search with ${syntax.query}.`]
		: [];
	const answer = (
		form: DocsIndexForm,
		head: string,
		lines: string[],
		ids: string[],
		groups?: string[],
		includeQualityGroups = true,
	): DocsAnswer<E & DocsIndexDetails> => ({
		text: [...(options.preface ? [options.preface] : []), options.lead ? `${options.lead} ${head}` : head, ...lines, ...(includeQualityGroups ? [...qualityLines, ...footer] : [])].join("\n"),
		details: {
			...((options.extra ?? {}) as E),
			...(options.metadata === undefined ? {} : { metadata: options.metadata }),
			ids,
			...(groups === undefined ? {} : { groups }),
			index_form: form,
			total,
		},
	});
	const fits = (candidate: DocsAnswer<unknown>) => docsEnvelopeChars(candidate) <= DOCS_LIST_ENVELOPE_CHARS;
	const ids = pages.map((page) => page.id);
	const open = `${total} docs. Open one with ${syntax.open}; search with ${syntax.query}.`;
	const lined = (form: DocsIndexForm, summaryChars: number) =>
		answer(form, open, ["id | title | kind | summary", ...pages.map((page) => docsLine(page, summaryChars))], ids);

	const full = lined("full", DOCS_LINE_SUMMARY_CHARS);
	if (fits(full)) return full;
	// The longest common summary length that still fits, by halving.
	let low = SHORT_SUMMARY_MIN_CHARS;
	let high = DOCS_LINE_SUMMARY_CHARS - 1;
	let short: ReturnType<typeof lined> | undefined;
	while (low <= high) {
		const middle = Math.floor((low + high) / 2);
		const candidate = lined("short", middle);
		if (fits(candidate)) {
			short = candidate;
			low = middle + 1;
		} else high = middle - 1;
	}
	if (short) return short;
	const titles = answer("titles", open, ["id | title", ...pages.map((page) => `${flatText(page.id)} | ${cutLine(page.title, DOCS_TITLE_CHARS)}${docsQualityLabel(page)}`)], ids);
	if (fits(titles)) return titles;
	const bare = answer("ids", open, ["id", ...pages.map((page) => flatText(page.id) + docsQualityLabel(page))], ids);
	if (fits(bare)) return bare;

	// Groups by id prefix: as many as fit one answer, each with its count and,
	// room permitting, one or two example titles.
	const groupsAnswer = (groups: readonly DocsGroup[], examples: number) => {
		const example = groups[0]?.selector ?? "";
		const head = `${total} docs, too many to list. List a group with ${syntax.paths}, e.g. ${syntax.group(example)}; or search with ${syntax.query}.`;
		const rows = groups.map(({ selector, pages: members }) => {
			const titles = members.slice(0, examples).map((page) => cutLine(page.title, GROUP_EXAMPLE_CHARS));
			return `${selector} | ${members.length}${titles.length ? ` | e.g. ${titles.join("; ")}` : ""}`;
		});
		return answer(
			"groups",
			head,
			[examples ? "doc_paths | pages | e.g." : "doc_paths | pages", ...rows],
			[],
			groups.map(({ selector }) => selector),
		);
	};
	for (let most = 160; most >= 1; most = Math.floor(most / 2)) {
		const groups = splitGroups(pages, options.base ?? "", most);
		// A group as large as the list would answer a call with itself.
		if (groups.length < 2 || groups.some((group) => group.pages.length >= total)) break;
		for (const examples of [2, 1, 0]) {
			const candidate = groupsAnswer(groups, examples);
			if (fits(candidate)) return candidate;
		}
		// Too many groups even without examples: ask for fewer folders, so the
		// split goes by character, which yields at most one group per character.
	}
	// The last guard: never over the ceiling, whatever the pages look like.
	return answer("count", `${total} docs, too many to list or group. Search with ${syntax.query}.`, [], [], undefined, false);
}

/** One cut of a section: its text and how much of the source it consumed. */
interface SectionPart {
	text: string;
	/** UTF-16 units of the source this part covers. */
	consumed: number;
	/** The fence line still open at the cut, which the next part reopens. */
	openFence?: string;
}

/** The fence opened (or closed) by `line`, following CommonMark: ``` or ~~~, up to 3 spaces in. */
function fenceMarker(line: string): { marker: string; info: string } | undefined {
	const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
	if (!match) return undefined;
	const marker = match[1] ?? "";
	const info = match[2] ?? "";
	if (marker.startsWith("`") && info.includes("`")) return undefined;
	return { marker, info };
}

/**
 * Cut `text` at the last line break that keeps the part (with a closing fence
 * when one is open) within `limit`; a single line longer than `limit` is cut
 * inside it. An open fence is closed with its own marker and reported, so the
 * next part can reopen it.
 */
function cutPart(text: string, limit: number, reopen?: string): SectionPart {
	const prefix = reopen ? `${reopen}\n` : "";
	const room = Math.max(1, limit - prefix.length);
	if (text.length <= room) return { text: prefix + text, consumed: text.length };
	const fenceAt = (upto: number) => {
		let open: string | undefined = reopen;
		let marker = reopen ? (fenceMarker(reopen)?.marker ?? "```") : undefined;
		for (const line of text.slice(0, upto).split("\n")) {
			const fence = fenceMarker(line);
			if (!fence) continue;
			if (marker === undefined) {
				marker = fence.marker;
				open = line;
			} else if (fence.marker[0] === marker[0] && fence.marker.length >= marker.length && fence.info.trim() === "") {
				marker = undefined;
				open = undefined;
			}
		}
		return { open, marker };
	};
	for (let budget = room; budget > 0; ) {
		const head = cutUnits(text, budget);
		const lineEnd = head.lastIndexOf("\n");
		const end = lineEnd > 0 ? lineEnd + 1 : head.length;
		const { open, marker } = fenceAt(end);
		const close = marker ? `${end === lineEnd + 1 ? "" : "\n"}${marker}` : "";
		const body = text.slice(0, end);
		if (body.length + close.length <= room || budget <= close.length + 1) {
			const kept = cutUnits(body, room - close.length);
			return {
				text: prefix + kept + close,
				consumed: kept.length,
				...(marker && open ? { openFence: open.trim() } : {}),
			};
		}
		budget = Math.min(budget - 1, room - close.length);
	}
	return { text: prefix + cutUnits(text, room), consumed: cutUnits(text, room).length };
}

/**
 * Part `part` (from 1) of a section cut into pieces of at most `limit`
 * characters each, or undefined past the last part. Parts are fixed by the
 * text, so the same section and part number always give the same piece.
 */
export function sectionPart(text: string, part: number, limit: number): { text: string; parts: number; last: boolean } | undefined {
	const pieces: string[] = [];
	let offset = 0;
	let reopen: string | undefined;
	while (offset < text.length) {
		const piece = cutPart(text.slice(offset), limit, reopen);
		pieces.push(piece.text);
		offset += Math.max(1, piece.consumed);
		reopen = piece.openFence;
	}
	const index = part - 1;
	if (index < 0 || index >= pieces.length) return undefined;
	return { text: pieces[index] as string, parts: pieces.length, last: index === pieces.length - 1 };
}

/** `Heading (part N)`: a section name asking for one part of a long section. */
export function parsePartSelector(section: string): { section: string; part: number } {
	const match = /^(.*\S)\s+\(part (\d+)\)$/i.exec(section.trim());
	return match ? { section: match[1] as string, part: Number(match[2]) } : { section, part: 1 };
}

/** One heading of a page, as the outline names it. */
export interface OutlineSection {
	/** The name `section` accepts for this heading. */
	name: string;
	level: number;
}

/**
 * The outline's list of sections within {@link OUTLINE_SECTIONS_CHARS}: deeper
 * levels are dropped first, then the list is cut with a count of the rest.
 * Each line is one name, exactly as `section` accepts it.
 */
export function outlineSectionLines(sections: readonly OutlineSection[]): string[] {
	const levels = [...new Set(sections.map((section) => section.level))].sort((a, b) => b - a);
	let shown = [...sections];
	const size = (list: readonly OutlineSection[]) => list.reduce((sum, section) => sum + section.name.length + 3, 0);
	for (const level of levels) {
		if (size(shown) <= OUTLINE_SECTIONS_CHARS || levels.length < 2) break;
		const shallower = shown.filter((section) => section.level < level);
		if (shallower.length === 0) break;
		shown = shallower;
	}
	const lines: string[] = [];
	let used = 0;
	for (const section of shown) {
		// Never cut: a cut name would not be accepted back as `section`.
		const line = `- ${flatText(section.name)}`;
		if (used + line.length + 1 > OUTLINE_SECTIONS_CHARS) break;
		lines.push(line);
		used += line.length + 1;
	}
	const rest = sections.length - lines.length;
	return rest > 0 ? [...lines, `- and ${rest} more sections${shown.length < sections.length ? " (deeper headings are left out; open a section to see its own)" : ""}`] : lines;
}

/** The one content line on a version mismatch, or nothing. */
export function mismatchLine(metadata: DocsMetadata | undefined): string | undefined {
	if (metadata?.compatibility !== "mismatch") return undefined;
	return `Version mismatch: these docs (${metadata.corpus_revision}) may not match the connected server (${metadata.server_revision}).`;
}
