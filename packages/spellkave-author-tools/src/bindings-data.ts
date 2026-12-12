/*
 * Reads the world API data of `@spellkave/bindings` in any host.
 *
 * Only data files of the package are read here, never its generated code:
 * `world.docs.json` and `world.schema.json`, as JSON module imports, so every
 * host that loads author-tools reads them, browsers included: a bundler
 * inlines or splits the two files. The docs catalogue is also available
 * synchronously for docs-to-explain hints; the schema loads on first use.
 * Files under `docs/` are read by the Node-only `node/bindings-docs.ts`. The bindings seam guard
 * (`scripts/check-bindings-seam.ts`) allows these two modules and refuses
 * every other import of the package from author-tools.
 */
import worldDocs from "@spellkave/bindings/world.docs.json" with { type: "json" };

/** One documented public table, view, reducer or procedure in `world.docs.json`. */
export interface WorldDocEntry {
	readonly summary?: string;
	readonly description?: string;
	/** Named sections, such as `Authority` and `Errors` on a reducer or `Visibility` on a view. */
	readonly sections?: Readonly<Record<string, string>>;
}

/** `world.docs.json`: descriptions of the public world API, keyed by name. */
export interface WorldDocs {
	readonly tables: Readonly<Record<string, WorldDocEntry>>;
	readonly views: Readonly<Record<string, WorldDocEntry>>;
	readonly reducers: Readonly<Record<string, WorldDocEntry>>;
	readonly procedures: Readonly<Record<string, WorldDocEntry>>;
}

/** The parts of `world.schema.json` that SDK tools read. */
export interface WorldSchema {
	readonly tables: Readonly<Record<string, { readonly access?: string; readonly columns?: readonly string[] }>>;
	readonly views: Readonly<Record<string, { readonly params?: readonly string[]; readonly columns?: readonly string[] }>>;
	readonly reducers: Readonly<Record<string, { readonly visibility?: string; readonly params?: readonly string[] }>>;
}

let schema: Promise<WorldSchema> | undefined;

/** Pinned public catalogue, also used by synchronous docs answers. */
export const worldDocsCatalogue = worldDocs as unknown as WorldDocs;

/** Descriptions of the public world API of the pinned bindings version. */
export function loadWorldDocs(): Promise<WorldDocs> {
	return Promise.resolve(worldDocsCatalogue);
}

/** The schema contract of the pinned bindings version. */
export function loadWorldSchema(): Promise<WorldSchema> {
	schema ??= import("@spellkave/bindings/world.schema.json", { with: { type: "json" } }).then(
		(module) => module.default as unknown as WorldSchema,
	);
	return schema;
}
