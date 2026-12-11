import { loadWorldDocs, loadWorldSchema, type WorldDocEntry } from "./bindings-data.ts";
import { nearestNames } from "./nearest-names.ts";

/** World API kinds that `spellkave_explain` answers from the pinned bindings package. */
export type WorldApiKind = "table" | "view" | "reducer";

/** Characters of JSON an answer may hold unless the caller asks for `full`. */
export const WORLD_API_ANSWER_LIMIT = 3000;

const GROUP = { table: "tables", view: "views", reducer: "reducers" } as const;

/** The long text fields, in the order they fill what the limit leaves. */
const TEXT_FIELDS = ["authority", "errors", "visibility", "description"] as const;
type TextField = (typeof TEXT_FIELDS)[number];

export type WorldApiAnswer =
	| ({
			ok: true;
			kind: WorldApiKind;
			id: string;
			summary?: string;
			/** `name: Type` per parameter of a reducer or view. */
			params?: readonly string[];
			/** `name: Type` per column of a table or view. */
			columns?: readonly string[];
			/** Text fields cut, or left out, to keep the answer within the limit. */
			truncated?: TextField[];
			/** Characters of the uncut answer, when `truncated` is present. */
			full_chars?: number;
	  } & Partial<Record<TextField, string>>)
	| {
			ok: false;
			kind: WorldApiKind;
			id: string;
			/** False when the schema has the name but marks it private or internal. */
			public?: false;
			/** Other kinds with exactly this name, a procedure included. */
			other_kinds?: (WorldApiKind | "procedure")[];
			nearest_ids: string[];
	  };

/** Whether the schema marks `id` of `group` as not served to clients. */
function notPublic(schema: Record<string, Record<string, Record<string, unknown>>>, group: string, id: string): boolean {
	const shape = Object.hasOwn(schema[group] ?? {}, id) ? schema[group]![id]! : undefined;
	return shape !== undefined && (shape.access === "private" || shape.visibility === "internal" || shape.public === false);
}

const size = (value: unknown) => JSON.stringify(value).length;

/**
 * The longest start of `text` that ends at a paragraph break, else at a
 * sentence break, and whose JSON string takes at most `budget` characters.
 * Empty when not even one sentence fits.
 */
export function cutAtBreak(text: string, budget: number): string {
	for (const pattern of [/\n\n/g, /[.!?](?=\s)/g]) {
		let best = "";
		for (const match of text.matchAll(pattern)) {
			const end = pattern.source === "\\n\\n" ? match.index : match.index + 1;
			const candidate = text.slice(0, end).trimEnd();
			if (size(candidate) > budget) break;
			best = candidate;
		}
		if (best !== "") return best;
	}
	return "";
}

/**
 * Keep the answer within the limit: summary, params and columns stay whole;
 * authority, errors, visibility and description then fill what is left in
 * that order, each cut at a paragraph or sentence break.
 */
function fitAnswer(answer: Record<string, unknown>, limit: number): Record<string, unknown> {
	const full_chars = size(answer);
	if (full_chars <= limit) return answer;
	const fitted: Record<string, unknown> = Object.fromEntries(
		Object.entries(answer).filter(([key]) => !(TEXT_FIELDS as readonly string[]).includes(key)),
	);
	const truncated: TextField[] = [];
	// Room for the two bookkeeping fields, with every text field named.
	const bookkeeping = size({ truncated: TEXT_FIELDS, full_chars });
	for (const field of TEXT_FIELDS) {
		const text = answer[field];
		if (typeof text !== "string") continue;
		const left = limit - size(fitted) - bookkeeping - `,"${field}":`.length;
		if (size(text) <= left) {
			fitted[field] = text;
			continue;
		}
		truncated.push(field);
		const cut = cutAtBreak(text, left);
		if (cut !== "") fitted[field] = cut;
	}
	return { ...fitted, truncated, full_chars };
}

/**
 * Explain one public table, view or reducer of the world: its summary and
 * description from `world.docs.json`, its parameters or columns from
 * `world.schema.json`, and the documented sections (a reducer's Authority and
 * Errors, a view's Visibility). Both files come from the pinned bindings
 * package; nothing is read from a world. Unless `full`, the answer is cut to
 * `WORLD_API_ANSWER_LIMIT` characters.
 */
export async function explainWorldApi(
	kind: WorldApiKind,
	id: string,
	options: { full?: boolean } = {},
): Promise<WorldApiAnswer> {
	const [docs, schema] = await Promise.all([loadWorldDocs(), loadWorldSchema()]);
	const group = GROUP[kind];
	const entry: WorldDocEntry | undefined = Object.hasOwn(docs[group], id) ? docs[group][id] : undefined;
	if (entry === undefined) {
		const other_kinds: (WorldApiKind | "procedure")[] = (Object.keys(GROUP) as WorldApiKind[]).filter(
			(other) => other !== kind && Object.hasOwn(docs[GROUP[other]], id),
		);
		if (Object.hasOwn(docs.procedures, id)) other_kinds.push("procedure");
		return {
			ok: false,
			kind,
			id,
			...(notPublic(schema as never, group, id) ? { public: false as const } : {}),
			...(other_kinds.length > 0 ? { other_kinds } : {}),
			nearest_ids: nearestNames(id, Object.keys(docs[group])),
		};
	}
	const shape = schema[group][id] as { columns?: readonly string[]; params?: readonly string[] } | undefined;
	const sections = entry.sections ?? {};
	const answer: Record<string, unknown> = {
		ok: true,
		kind,
		id,
		...(entry.summary === undefined ? {} : { summary: entry.summary }),
		...(shape?.params !== undefined && shape.params.length > 0 ? { params: shape.params } : {}),
		...(shape?.columns === undefined ? {} : { columns: shape.columns }),
		...(sections.Authority === undefined ? {} : { authority: sections.Authority }),
		...(sections.Errors === undefined ? {} : { errors: sections.Errors }),
		...(sections.Visibility === undefined ? {} : { visibility: sections.Visibility }),
		...(entry.description === undefined ? {} : { description: entry.description }),
	};
	return (options.full === true ? answer : fitAnswer(answer, WORLD_API_ANSWER_LIMIT)) as WorldApiAnswer;
}
