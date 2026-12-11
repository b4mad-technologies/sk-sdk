import { loadWorldDocs, loadWorldSchema, type WorldDocEntry } from "./bindings-data.ts";
import { nearestNames } from "./nearest-names.ts";

/** World API kinds that `spellkave_explain` answers from the pinned bindings package. */
export type WorldApiKind = "table" | "view" | "reducer";

const GROUP = { table: "tables", view: "views", reducer: "reducers" } as const;

export type WorldApiAnswer =
	| {
			ok: true;
			kind: WorldApiKind;
			id: string;
			summary?: string;
			description?: string;
			/** `name: Type` per column of a table or view. */
			columns?: readonly string[];
			/** `name: Type` per parameter of a reducer or view. */
			params?: readonly string[];
			/** A reducer's Authority section. */
			authority?: string;
			/** A reducer's Errors section. */
			errors?: string;
			/** A view's Visibility section. */
			visibility?: string;
	  }
	| {
			ok: false;
			kind: WorldApiKind;
			id: string;
			/** Present and false when the schema has the name but the world does not serve it to clients. */
			public?: false;
			/** Other world API kinds with exactly this name, so a wrong `kind` resolves in one more call. */
			other_kinds?: WorldApiKind[];
			nearest_ids: string[];
	  };

/**
 * Explain one public table, view or reducer of the world: its description from
 * `world.docs.json`, its columns or parameters from `world.schema.json`, and
 * the documented sections (a reducer's Authority and Errors, a view's
 * Visibility). Both files come from the pinned bindings package; nothing is
 * read from a world.
 */
export async function explainWorldApi(kind: WorldApiKind, id: string): Promise<WorldApiAnswer> {
	const [docs, schema] = await Promise.all([loadWorldDocs(), loadWorldSchema()]);
	const group = GROUP[kind];
	const entry: WorldDocEntry | undefined = Object.hasOwn(docs[group], id) ? docs[group][id] : undefined;
	if (entry === undefined) {
		const other_kinds = (Object.keys(GROUP) as WorldApiKind[]).filter(
			(other) => other !== kind && Object.hasOwn(docs[GROUP[other]], id),
		);
		return {
			ok: false,
			kind,
			id,
			...(Object.hasOwn(schema[group], id) ? { public: false as const } : {}),
			...(other_kinds.length > 0 ? { other_kinds } : {}),
			nearest_ids: nearestNames(id, Object.keys(docs[group])),
		};
	}
	const shape = schema[group][id] as { columns?: readonly string[]; params?: readonly string[] } | undefined;
	const sections = entry.sections ?? {};
	return {
		ok: true,
		kind,
		id,
		...(entry.summary === undefined ? {} : { summary: entry.summary }),
		...(entry.description === undefined ? {} : { description: entry.description }),
		...(shape?.params !== undefined && shape.params.length > 0 ? { params: shape.params } : {}),
		...(shape?.columns === undefined ? {} : { columns: shape.columns }),
		...(sections.Authority === undefined ? {} : { authority: sections.Authority }),
		...(sections.Errors === undefined ? {} : { errors: sections.Errors }),
		...(sections.Visibility === undefined ? {} : { visibility: sections.Visibility }),
	};
}
