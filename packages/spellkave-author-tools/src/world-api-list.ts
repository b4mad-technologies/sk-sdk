import { explainCall, type CallStyle } from "./call-style.ts";
import { worldDocsCatalogue, type WorldDocEntry } from "./bindings-data.ts";
import { cutLine, DOCS_LIST_ENVELOPE_CHARS, docsEnvelopeChars, type DocsAnswer } from "./docs-answer.ts";
import type { WorldApiKind } from "./world-api-explain.ts";

export interface WorldApiList {
	ok: true;
	shape: "list";
	kind: WorldApiKind;
	prefix?: string;
	total: number;
	list_form: "names" | "groups" | "count";
	entries: { id: string; summary: string }[];
	groups?: { prefix: string; count: number }[];
}

/** A bounded public catalogue; narrowing uses a literal name prefix. */
export function worldApiListAnswer(
	kind: WorldApiKind,
	prefix = "",
	catalogue: Readonly<Record<string, WorldDocEntry>> = worldDocsCatalogue[`${kind}s`],
	callStyle: CallStyle = "tool-call",
): DocsAnswer<WorldApiList> {
	const names = Object.keys(catalogue).filter((id) => id.startsWith(prefix)).sort();
	const total = names.length;
	const base = { ok: true as const, shape: "list" as const, kind, ...(prefix ? { prefix } : {}), total };
	const head = `${total} ${kind}s${prefix ? ` with prefix "${prefix}"` : ""}. Explain one with ${explainCall(callStyle, kind, "<id>")}.`;
	const fits = (answer: DocsAnswer<WorldApiList>) => docsEnvelopeChars(answer) <= DOCS_LIST_ENVELOPE_CHARS;
	// Keep a summary on every name line; group instead of dropping summaries.
	for (const chars of [90, 60, 30, 20]) {
		const entries = names.map((id) => ({ id, summary: cutLine(catalogue[id]?.summary ?? catalogue[id]?.description ?? "No summary available.", chars) }));
		const answer: DocsAnswer<WorldApiList> = {
			text: [head, "name | summary", ...entries.map(({ id, summary }) => `${id} | ${summary}`)].join("\n"),
			details: { ...base, list_form: "names", entries },
		};
		if (fits(answer)) return answer;
	}
	// Skip the common stem (e.g. r_) before splitting, so every group is
	// smaller than the selection. Prefer underscore-delimited name prefixes.
	let stem = names[0] ?? prefix;
	for (const name of names) while (!name.startsWith(stem)) stem = stem.slice(0, -1);
	for (const words of [true, false]) {
		const counts = new Map<string, number>();
		const entries = names.includes(stem) ? [{ id: stem, summary: cutLine(catalogue[stem]?.summary ?? catalogue[stem]?.description ?? "No summary available.", 90) }] : [];
		for (const name of names) {
			if (name === stem) continue;
			const boundary = words ? name.indexOf("_", stem.length) : -1;
			const key = boundary >= 0 ? name.slice(0, boundary + 1) : name.slice(0, stem.length + 1);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		const groups = [...counts].map(([prefix, count]) => ({ prefix, count }));
		// Prefix selectors must partition the names; a short word fallback
		// such as e must not overlap a longer selector such as entity_.
		const selectors = [...counts.keys()].sort();
		if (selectors.some((selector, i) => i > 0 && selector.startsWith(selectors[i - 1]!))) continue;
		const answer: DocsAnswer<WorldApiList> = {
			text: [
				`${head} Too many to list; narrow with prefix, e.g. ${explainCall(callStyle, kind, undefined, groups[0]?.prefix ?? prefix)}.`,
				...(entries.length ? ["name | summary", ...entries.map(({ id, summary }) => `${id} | ${summary}`)] : []),
				"prefix | count",
				...groups.map(({ prefix, count }) => `${prefix} | ${count}`),
			].join("\n"),
			details: { ...base, list_form: "groups", entries, groups },
		};
		if (groups.length + entries.length > 1 && fits(answer)) return answer;
	}
	return {
		text: `${head} Too many to list or group; narrow with prefix (${explainCall(callStyle, kind, undefined, "<name-prefix>")}).`,
		details: { ...base, list_form: "count", entries: [] },
	};
}

/** One host-specific hint line; exact matches are case-sensitive catalogue names. */
export function worldApiExplainHint(id?: string, callStyle: CallStyle = "tool-call"): string {
	const kinds = ["table", "view", "reducer"] as const;
	const matches = id === undefined ? [] : kinds.filter((kind) => Object.hasOwn(worldDocsCatalogue[`${kind}s`], id));
	return matches.length
		? `World API name: use ${matches.map((kind) => explainCall(callStyle, kind, id)).join(" or ")}.`
		: `For world API names, use ${kinds.map((kind) => explainCall(callStyle, kind)).join(", ")}; add an id to explain one.`;
}

/** Whether a query is exactly a public catalogue name. */
export function isWorldApiName(id: string): boolean {
	return (["tables", "views", "reducers"] as const).some((group) => Object.hasOwn(worldDocsCatalogue[group], id));
}
