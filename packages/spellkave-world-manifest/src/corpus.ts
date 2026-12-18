// Shared types of the authoring docs and the section helpers that read a
// page body by heading. The served docs index lives in
// `@spellkave/author-tools` (`src/docs-corpus.ts`), built at preparation from
// page front matter; this package keeps no page list of its own.

import type { DocsAudience, DocsMetadata } from "@spellkave/world-model/docs-metadata";

/**
 * Page kinds include server guides, references, topics and changelog, plus
 * SDK tutorials and worked manifest examples.
 */
export type AuthoringDocKind =
	| "overview"
	| "recipe"
	| "pattern"
	| "repair"
	| "guide"
	| "tutorial"
	| "reference"
	| "changelog";

export interface AuthoringDoc {
	/** Derived page facts; legacy custom corpora may omit them. */
	quality?: DocsMetadata["quality"];
	quality_evidence?: string[];
	updated?: string;
	provenance?: DocsMetadata["provenance"];
	id: string;
	title: string;
	kind: AuthoringDocKind;
	/** One-line summary from the page's front matter; never the body. */
	summary: string;
	tags: string[];
	body: string;
	/** Repository-relative build input for a guide owned by another product package. */
	source_path?: string;
	/**
	 * Readers the page is true for. Absent means author-only. A page tagged
	 * `player` is served to callers without the AUTHOR role; tag it only when
	 * every statement holds for a reader who has no AUTHOR tools.
	 */
	audience?: (DocsAudience | "developer")[];
	/** Server reference pages: the subsystem the page belongs to, from its front matter. */
	system?: string;
	/** Authored publication facts; omitted for established corpus material. */
	publication?: Pick<
		DocsMetadata,
		"content_status" | "supported_surfaces" | "feature_prerequisites"
	>;
	/**
	 * The worked manifest for an example-backed doc (#1983). Present exactly
	 * when `docs/examples/<id>.toml` exists — which is what made a separate
	 * `examples show` command necessary before: the doc `body` is the prose
	 * companion ("Companion to `<id>.toml`"), never the copyable TOML itself,
	 * so a caller who found the right doc still could not act on it. Carrying
	 * the payload on the doc collapses "search the corpus" and "fetch the
	 * example" into one lookup over one id space.
	 */
	toml?: string;
	/** Diagnostics {@link toml} is expected to produce, empty for a clean example. */
	expectedDiagnostics?: string[];
	/**
	 * The example's own `docs/examples/<id>.md` walkthrough, set ONLY when this
	 * id also has separate concept prose (`docs/<id>.md`) that already owns
	 * `body`. For an example-only doc the walkthrough IS the body, so carrying
	 * it twice would just double the payload of a corpus whose whole design is
	 * to pull the smallest useful slice.
	 */
	walkthrough?: string;
}

export interface AuthoringExample {
	id: string;
	intent: string;
	tags: string[];
	toml: string;
	expectedDiagnostics: string[];
}

export interface CorpusQueryResult<T> {
	item: T;
	score: number;
}

export function isSupportedAuthoringDoc(doc: AuthoringDoc): boolean {
	return !doc.publication || doc.publication.content_status === "implemented";
}

/** The author view is the whole corpus; the player view holds only pages tagged `player`. */
export function isAuthoringDocForAudience(doc: AuthoringDoc, audience: DocsAudience): boolean {
	return audience === "author" || (doc.audience?.includes("player") ?? false);
}

/** Package-owned corpora cannot silently replace another package's document. */
export function composePublicDocCorpora(
	corpora: readonly (readonly AuthoringDoc[])[],
): AuthoringDoc[] {
	const byId = new Map<string, AuthoringDoc>();
	for (const corpus of corpora)
		for (const doc of corpus) {
			if (byId.has(doc.id)) throw new Error(`duplicate public document id "${doc.id}"`);
			byId.set(doc.id, doc);
		}
	return [...byId.values()];
}

/** Heading text → github-like anchor slug. */
export function authoringHeadingAnchor(heading: string): string {
	return heading
		.trim()
		.toLowerCase()
		.replace(/[`*_~]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

export interface AuthoringDocSection {
	heading: string;
	anchor: string;
	body: string;
	level: number;
}

/**
 * Split a markdown body into heading sections (ATX `#`..`######` only, indented by at
 * most three spaces, closing `#`s dropped). Lines inside fenced code blocks are body
 * text, never headings, so a `#` comment in a TOML or shell example does not start a
 * section. The corpus has no setext headings and no headings inside HTML comments; a
 * corpus test keeps it that way instead of this parser handling them.
 */
export function listAuthoringDocSections(body: string): AuthoringDocSection[] {
	const lines = body.split("\n");
	const sections: AuthoringDocSection[] = [];
	let current: AuthoringDocSection | undefined;
	let fence: string | undefined;
	for (const line of lines) {
		const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
		let fenceLine = false;
		if (fenceMatch) {
			const marker = fenceMatch[1] ?? "";
			const info = fenceMatch[2] ?? "";
			if (fence === undefined) {
				// CommonMark: a backtick fence's info string may not contain a backtick.
				if (!(marker.startsWith("`") && info.includes("`"))) {
					fence = marker;
					fenceLine = true;
				}
			} else if (marker[0] === fence[0] && marker.length >= fence.length && info.trim() === "") {
				fence = undefined;
				fenceLine = true;
			}
		}
		const match =
			fence === undefined && !fenceLine ? /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line) : null;
		if (match) {
			if (current) sections.push(current);
			const heading = (match[2] ?? "").replace(/(?:^|[ \t]+)#+$/, "").trim();
			current = {
				heading,
				anchor: authoringHeadingAnchor(heading),
				level: (match[1] ?? "#").length,
				body: `${line}\n`,
			};
			continue;
		}
		if (current) current.body += `${line}\n`;
	}
	if (current) sections.push(current);
	return sections;
}

/** Outcome of looking up one heading in a doc body. */
export type AuthoringDocSectionLookup =
	| {
			kind: "found";
			/** The heading with its whole subtree as `body`. */
			section: AuthoringDocSection;
			/** The heading's own text, up to its first subheading. */
			ownBody: string;
			/** A selector for each direct subheading, as `findAuthoringDocSection` accepts it. */
			subsections: string[];
	  }
	| { kind: "ambiguous"; matches: string[] }
	| { kind: "unknown" };

/** Parsed sections with each one's parent index (nearest earlier heading of a lower level). */
function sectionTree(body: string): { sections: AuthoringDocSection[]; parents: (number | undefined)[] } {
	const sections = listAuthoringDocSections(body);
	const parents: (number | undefined)[] = [];
	const stack: number[] = [];
	sections.forEach((section, index) => {
		while (stack.length > 0 && (sections[stack[stack.length - 1] ?? 0]?.level ?? 0) >= section.level) {
			stack.pop();
		}
		parents.push(stack[stack.length - 1]);
		stack.push(index);
	});
	return { sections, parents };
}

/**
 * Candidates matching `text`: exact heading text first, then the normalised anchor, then
 * headings that contain the text; the first tier with a match wins.
 */
function matchHeading(sections: readonly AuthoringDocSection[], candidates: readonly number[], text: string): number[] {
	const needle = text.trim().toLowerCase();
	if (!needle) return [];
	const needleAnchor = authoringHeadingAnchor(text);
	const tiers: ((s: AuthoringDocSection) => boolean)[] = [
		(s) => s.heading.toLowerCase() === needle,
		(s) => needleAnchor !== "" && s.anchor === needleAnchor,
		(s) => s.heading.toLowerCase().includes(needle),
	];
	for (const tier of tiers) {
		const hits = candidates.filter((index) => tier(sections[index] as AuthoringDocSection));
		if (hits.length > 0) return hits;
	}
	return [];
}

function isDescendant(parents: readonly (number | undefined)[], index: number, ancestor: number): boolean {
	for (let at = parents[index]; at !== undefined; at = parents[at]) if (at === ancestor) return true;
	return false;
}

/** Sections a selector names: a heading, or `Parent > Heading` when the heading alone is not unique. */
function resolveSelector(
	sections: readonly AuthoringDocSection[],
	parents: readonly (number | undefined)[],
	selector: string,
): number[] {
	const all = sections.map((_, index) => index);
	const whole = matchHeading(sections, all, selector);
	if (whole.length === 1 || !selector.includes(">")) return whole;
	const parts = selector.split(">").map((part) => part.trim());
	if (parts.some((part) => part === "")) return whole;
	let current = matchHeading(sections, all, parts[0] ?? "");
	for (const part of parts.slice(1)) {
		const below = all.filter((index) => current.some((ancestor) => isDescendant(parents, index, ancestor)));
		current = matchHeading(sections, below, part);
	}
	return current.length === 1 || whole.length === 0 ? current : whole;
}

/** The shortest `Parent > Heading` selector that names the section at `index` alone. */
function sectionSelector(
	sections: readonly AuthoringDocSection[],
	parents: readonly (number | undefined)[],
	index: number,
): string {
	const path = [(sections[index] as AuthoringDocSection).heading];
	let at = parents[index];
	while (at !== undefined) {
		const resolved = resolveSelector(sections, parents, path.join(" > "));
		if (resolved.length === 1 && resolved[0] === index) break;
		path.unshift((sections[at] as AuthoringDocSection).heading);
		at = parents[at];
	}
	return path.join(" > ");
}

/**
 * Look up one heading of a doc body by heading text, anchor, or a `Parent > Heading`
 * selector (whitespace around `>` is free; each part matches like a heading, and the
 * heading may sit at any depth below its parent). The result is the heading's whole
 * subtree: its own text and every deeper heading below it, up to the next heading of
 * the same or a higher level. Matching is case-insensitive: exact heading text wins over
 * an anchor match, which wins over a heading that only contains the text. When several
 * headings match at the winning tier, nothing is returned; `matches` gives a selector
 * for each that names it alone.
 */
export function findAuthoringDocSection(body: string, section: string): AuthoringDocSectionLookup {
	const { sections, parents } = sectionTree(body);
	const hits = resolveSelector(sections, parents, section);
	if (hits.length === 0) return { kind: "unknown" };
	if (hits.length > 1) {
		return { kind: "ambiguous", matches: hits.map((index) => sectionSelector(sections, parents, index)) };
	}
	const start = hits[0] ?? 0;
	const head = sections[start] as AuthoringDocSection;
	let end = start + 1;
	while (end < sections.length && (sections[end]?.level ?? 0) > head.level) end += 1;
	return {
		kind: "found",
		section: {
			...head,
			body: sections
				.slice(start, end)
				.map((s) => s.body)
				.join(""),
		},
		ownBody: head.body,
		subsections: sections.flatMap((_, index) =>
			parents[index] === start ? [sectionSelector(sections, parents, index)] : [],
		),
	};
}

/**
 * Return one heading's subtree by heading text, anchor or `Parent > Heading` selector;
 * `undefined` when no heading or more than one matches. It returns the heading with
 * every deeper heading below it, not only the text up to the next heading, and
 * `undefined` rather than the first of several matches. See {@link findAuthoringDocSection}.
 */
export function extractAuthoringDocSection(
	body: string,
	section: string,
): AuthoringDocSection | undefined {
	const lookup = findAuthoringDocSection(body, section);
	return lookup.kind === "found" ? lookup.section : undefined;
}
