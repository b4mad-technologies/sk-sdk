// D6 binding-drift types + runtime schema surface fetch.

import { BINDINGS_VERSION } from "./kernel_contract.generated.ts";

import {
	classifyRuntimeChange,
	foldCollisions,
	foldNames,
	normaliseItems,
	type RuntimeChange,
	type SchemaSnapshot,
	type UncheckedItem,
} from "./world-contract/index.ts";

export interface SchemaSurface {
	tables: string[];
	reducers: string[];
}

export class SchemaInventoryError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "SchemaInventoryError";
	}
}

const UPDATE_SK = 'npm install --global --prefix "$HOME/.local" @spellkave/cli@latest';
const VERSION_TEXT = /^(\d{1,6}\.\d{1,6}\.\d{1,6})(?:[-+][0-9A-Za-z.+-]{1,40})?$/;

/**
 * The `x.y.z` core of a version, or `undefined` when the value is not a short
 * version. Suffixes are dropped, so no other text from a server or a startup
 * message is ever forwarded or rendered.
 */
export function plainVersion(value: unknown): string | undefined {
	if (typeof value !== "string" || value.length > 64) return undefined;
	return VERSION_TEXT.exec(value)?.[1];
}

/** How the world module version relates to the bindings of this client. */
export type WorldVersionRelation = "world_newer" | "world_older" | "same_or_unknown";

/** Compare `x.y.z` versions; anything not comparable is `same_or_unknown`. */
export function compareWorldVersion(world: unknown, bindings: unknown = BINDINGS_VERSION): WorldVersionRelation {
	const w = plainVersion(world)?.split(".").map(Number);
	const b = plainVersion(bindings)?.split(".").map(Number);
	if (!w || !b) return "same_or_unknown";
	for (let i = 0; i < 3; i++) {
		if (w[i]! > b[i]!) return "world_newer";
		if (w[i]! < b[i]!) return "world_older";
	}
	return "same_or_unknown";
}

/** What to do when this client cannot read a world, by version relation. */
export function bindingMismatchAdvice(world: unknown, bindings: unknown = BINDINGS_VERSION): string {
	const relation = compareWorldVersion(world, bindings);
	if (relation === "world_newer")
		return `Update sk: ${UPDATE_SK}, or use a client built for the world's version.`;
	if (relation === "world_older")
		return `The world runs an older module than this sk build. Use a client built for world module ${plainVersion(world)}, or ask the world operator to update the world.`;
	return `If a newer sk is published, updating may help (${UPDATE_SK}); otherwise report this to the world operator.`;
}

export class BindingDriftError extends Error {
	readonly expected: SchemaSurface;
	readonly actual: SchemaSurface;
	readonly mismatchKind: "table" | "reducer" | "row-shape";
	readonly scope: "consumed";
	/** The bindings version this client was built with. */
	readonly bindingsVersion: string = BINDINGS_VERSION;
	/** The world module version (`x.y.z`), when `schema_version` could be read. */
	readonly moduleVersion?: string;

	constructor(
		expected: SchemaSurface,
		actual: SchemaSurface,
		mismatchKind: "table" | "reducer" | "row-shape",
		moduleVersion?: string,
	) {
		super(
			`BindingDriftError(${mismatchKind}): strict schema surface mismatch — expected ${expected[mismatchKind === "table" ? "tables" : "reducers"].join(",")} got ${actual[mismatchKind === "table" ? "tables" : "reducers"].join(",")}` +
				(mismatchKind === "row-shape" ? "" : `\n${bindingMismatchAdvice(moduleVersion)}`),
		);
		this.name = "BindingDriftError";
		this.expected = expected;
		this.actual = actual;
		this.mismatchKind = mismatchKind;
		this.scope = "consumed";
		const version = plainVersion(moduleVersion);
		if (version !== undefined) this.moduleVersion = version;
	}
}

const REQUIRED_SECTIONS = ["Typespace", "Tables", "Reducers", "CaseConversionPolicy"] as const;
const ALLOWED_SECTIONS = [
	...REQUIRED_SECTIONS,
	"Views",
	"ViewPrimaryKeys",
	"Types",
	"Schedules",
	"LifeCycleReducers",
	"ExplicitNames",
	// Array section. A module that defines a procedure publishes it.
	// Absent on every module that defines none; required sections stay the four above.
	"Procedures",
	// Declaration metadata only; not part of the consumed table/reducer surface.
	"Environment",
] as const;
type SectionKind = (typeof ALLOWED_SECTIONS)[number];

function isSectionKind(kind: string): kind is SectionKind {
	return (ALLOWED_SECTIONS as readonly string[]).includes(kind);
}

const OBJECT_SECTIONS = new Set<SectionKind>(["Typespace", "ExplicitNames"]);

function requireNonEmptyName(value: unknown, label: string, url: string): string {
	if (typeof value !== "string" || value.trim() === "") {
		throw new SchemaInventoryError(`Schema inventory malformed ${label} source_name: ${url}`);
	}
	return value;
}

function namedEntries(entries: unknown[], label: string, url: string): string[] {
	const names: string[] = [];
	const seen = new Set<string>();
	for (const entry of entries) {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
			throw new SchemaInventoryError(`Schema inventory malformed ${label} entry: ${url}`);
		}
		const name = requireNonEmptyName((entry as { source_name?: unknown }).source_name, label, url);
		if (seen.has(name)) {
			throw new SchemaInventoryError(`Schema inventory duplicate ${label} name '${name}': ${url}`);
		}
		seen.add(name);
		names.push(name);
	}
	return names;
}

function publicViewNames(entries: unknown[], url: string): string[] {
	const names: string[] = [];
	const seen = new Set<string>();
	for (const entry of entries) {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
			throw new SchemaInventoryError(`Schema inventory malformed Views entry: ${url}`);
		}
		const view = entry as { source_name?: unknown; is_public?: unknown };
		const name = requireNonEmptyName(view.source_name, "Views", url);
		if (typeof view.is_public !== "boolean") {
			throw new SchemaInventoryError(`Schema inventory malformed Views is_public: ${url}`);
		}
		if (seen.has(name)) {
			throw new SchemaInventoryError(`Schema inventory duplicate Views name '${name}': ${url}`);
		}
		seen.add(name);
		if (view.is_public) names.push(name);
	}
	return names;
}

function validateViewPrimaryKeys(entries: unknown[], views: unknown[], url: string): void {
	const knownViews = new Set(namedEntries(views, "Views", url));
	const seen = new Set<string>();
	for (const entry of entries) {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
			throw new SchemaInventoryError(`Schema inventory malformed ViewPrimaryKeys entry: ${url}`);
		}
		const key = entry as { view_source_name?: unknown; columns?: unknown };
		if (Object.keys(key).length !== 2) {
			throw new SchemaInventoryError(`Schema inventory malformed ViewPrimaryKeys entry: ${url}`);
		}
		const name = requireNonEmptyName(key.view_source_name, "ViewPrimaryKeys", url);
		if (!knownViews.has(name)) {
			throw new SchemaInventoryError(`Schema inventory ViewPrimaryKeys unknown view '${name}': ${url}`);
		}
		if (seen.has(name)) {
			throw new SchemaInventoryError(`Schema inventory duplicate ViewPrimaryKeys name '${name}': ${url}`);
		}
		seen.add(name);
		if (!Array.isArray(key.columns) || key.columns.length === 0) {
			throw new SchemaInventoryError(`Schema inventory malformed ViewPrimaryKeys columns: ${url}`);
		}
		const columns = new Set<string>();
		for (const column of key.columns) {
			const columnName = requireNonEmptyName(column, "ViewPrimaryKeys column", url);
			if (columns.has(columnName)) {
				throw new SchemaInventoryError(`Schema inventory duplicate ViewPrimaryKeys column '${columnName}': ${url}`);
			}
			columns.add(columnName);
		}
	}
}

/**
 * Parse a RawModuleDefV10 JSON body into the name surface. Rejects missing,
 * duplicate, or malformed known section/entry structure. Unknown single-key
 * sections are skipped without inspecting their payloads. onSkippedSection is an
 * opt-in diagnostic hook receiving section names only, never environment values.
 */
export function parseServerSurface(
	schema: unknown,
	url: string,
	onSkippedSection?: (kind: string) => void,
): SchemaSurface {
	if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
		throw new SchemaInventoryError(`Schema inventory is not an object: ${url}`);
	}
	const sections = (schema as { sections?: unknown }).sections;
	if (!Array.isArray(sections)) {
		throw new SchemaInventoryError(`Schema inventory missing sections: ${url}`);
	}

	const seen = new Set<string>();
	let tables: unknown[] | undefined;
	let views: unknown[] | undefined;
	let viewPrimaryKeys: unknown[] | undefined;
	let reducers: unknown[] | undefined;

	for (const section of sections) {
		if (typeof section !== "object" || section === null || Array.isArray(section)) {
			throw new SchemaInventoryError(`Schema inventory malformed section: ${url}`);
		}
		const keys = Object.keys(section);
		if (keys.length !== 1) {
			throw new SchemaInventoryError(`Schema inventory malformed section: ${url}`);
		}
		const kind = keys[0];
		if (kind === undefined) {
			throw new SchemaInventoryError(`Schema inventory malformed section: ${url}`);
		}
		if (seen.has(kind)) {
			throw new SchemaInventoryError(`Schema inventory duplicate ${kind} section: ${url}`);
		}
		seen.add(kind);
		if (!isSectionKind(kind)) {
			onSkippedSection?.(kind);
			continue;
		}
		const value = (section as Record<string, unknown>)[kind];
		if (kind === "CaseConversionPolicy") {
			if (
				typeof value !== "object" ||
				value === null ||
				Object.keys(value).length !== 1 ||
				!("None" in value) ||
				!Array.isArray(value.None) ||
				value.None.length !== 0
			) {
				throw new SchemaInventoryError(`Schema inventory unsupported ${kind}: ${url}`);
			}
			continue;
		}
		if (OBJECT_SECTIONS.has(kind)) {
			if (typeof value !== "object" || value === null || Array.isArray(value)) {
				throw new SchemaInventoryError(`Schema inventory ${kind} is not an object: ${url}`);
			}
			continue;
		}
		if (!Array.isArray(value)) {
			throw new SchemaInventoryError(`Schema inventory ${kind} is not an array: ${url}`);
		}
		if (kind === "Tables") tables = value;
		else if (kind === "Views") views = value;
		else if (kind === "ViewPrimaryKeys") viewPrimaryKeys = value;
		else if (kind === "Reducers") reducers = value;
	}

	for (const kind of REQUIRED_SECTIONS) {
		if (!seen.has(kind)) {
			throw new SchemaInventoryError(`Schema inventory missing ${kind}: ${url}`);
		}
	}

	const tableNames = namedEntries(tables ?? [], "Tables", url);
	const viewNames = publicViewNames(views ?? [], url);
	validateViewPrimaryKeys(viewPrimaryKeys ?? [], views ?? [], url);
	const reducerNames = namedEntries(reducers ?? [], "Reducers", url);
	const tableSet = new Set(tableNames);
	for (const name of viewNames) {
		if (tableSet.has(name)) {
			throw new SchemaInventoryError(`Schema inventory duplicate name '${name}': ${url}`);
		}
	}

	return {
		tables: [...tableNames, ...viewNames].sort(),
		reducers: [...reducerNames].sort(),
	};
}

/**
 * A consumed table, view or reducer whose served shape this client cannot
 * decode or call (sk-jay0.7.389.3): a changed, appended, removed or
 * reordered column, changed reducer arguments or return type, a changed named
 * type, a table made private. Thrown by connect() before the WebSocket opens,
 * so the client never decodes rows with the wrong layout. Extends
 * {@link BindingDriftError}, so existing handlers of the name check also catch
 * it. Only in "strict" mode (the default); "warn" connects and reports.
 */
export class BindingShapeError extends BindingDriftError {
	readonly changes: readonly RuntimeChange[];
	/** The world contract epoch this client was built for (build side only). */
	readonly clientEpoch: number;

	constructor(
		expected: SchemaSurface,
		actual: SchemaSurface,
		changes: readonly RuntimeChange[],
		clientEpoch: number,
		moduleVersion?: string,
	) {
		super(expected, actual, "row-shape", moduleVersion);
		this.name = "BindingShapeError";
		this.changes = changes;
		this.clientEpoch = clientEpoch;
		this.message = [
			`This sk build cannot read this world: its server bindings are ${BINDINGS_VERSION}, ` +
				`and the world's tables or calls differ${this.moduleVersion ? ` (world module ${this.moduleVersion})` : ""}. ` +
				bindingMismatchAdvice(this.moduleVersion),
			'Hosted apps can use shapeCheck "warn" (SPELLKAVE_SHAPE_CHECK=warn) to log instead of refusing. Each line reads client -> server:',
			...changes.map((c) => `  ${c.item}: ${c.detail}`),
		].join("\n");
	}
}

/** Best-effort version metadata, read only after a strict shape refusal. */
export async function fetchModuleVersion(
	serverUrl: string,
	dbName: string,
	token?: string,
): Promise<string | undefined> {
	try {
		const url = new URL(serverUrl.replace(/^ws:/, "http:").replace(/^wss:/, "https:"));
		url.pathname = `/v1/database/${encodeURIComponent(dbName)}/sql`;
		url.search = "";
		url.hash = "";
		const response = await fetch(url.toString(), {
			method: "POST",
			headers: { "Content-Type": "text/plain", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
			body: "SELECT version FROM schema_version",
			signal: AbortSignal.timeout(2_000),
		});
		if (!response.ok) return undefined;
		const statements: unknown = await response.json();
		if (!Array.isArray(statements) || statements.length !== 1) return undefined;
		const rows: unknown = statements[0]?.rows;
		if (!Array.isArray(rows) || rows.length !== 1 || !Array.isArray(rows[0]) || rows[0].length !== 1)
			return undefined;
		const version: unknown = rows[0][0];
		// Only render version text, never arbitrary server response content.
		return plainVersion(version);
	} catch {
		return undefined;
	}
}

export interface ShapeComparison {
	readonly breaking: readonly RuntimeChange[];
	readonly diagnostics: readonly RuntimeChange[];
	/** Consumed items the served definition did not let us read: not judged. */
	readonly unchecked: readonly UncheckedItem[];
}

const foldText = (s: string) => s.toLowerCase().replace(/_/g, "");

/**
 * Compares the served module definition with the contract this client was
 * built with, for the items the contract lists only, with the connect-time
 * (decode and call) rules of `@spellkave/bindings/contract`. Names are folded
 * on both sides (the node re-cases identifiers; BSATN carries no names). An
 * item the served definition does not let us read is `unchecked`, never a
 * refusal: the check adds no fail-closed surface beyond the consumed shapes.
 */
export function compareServedShape(served: unknown, contract: SchemaSnapshot): ShapeComparison {
	const {
		snapshot: server,
		unchecked,
		moduleUnreadable,
	} = normaliseItems(served, {
		tables: [...Object.keys(contract.tables), ...Object.keys(contract.views)],
		reducers: Object.keys(contract.reducers),
	});
	// A module-level definition we cannot read leaves every item unjudged:
	// report it, refuse nothing (the name check above already ran).
	if (moduleUnreadable) return { breaking: [], diagnostics: [], unchecked };
	const keep = foldCollisions(contract, server);
	const folded = classifyRuntimeChange(foldNames(contract, keep), foldNames(server, keep));
	// Judge on folded names; report in the module's own spelling where the
	// unfolded comparison names the same change.
	const spelled = classifyRuntimeChange(contract, server);
	const changes = folded.map(
		(f) =>
			spelled.find(
				(s) => foldText(s.item) === foldText(f.item) && foldText(s.detail) === foldText(f.detail),
			) ?? f,
	);
	const uncheckedNames = new Set(unchecked.map((u) => u.item));
	return {
		breaking: changes.filter((c) => c.verdict === "breaking" && !uncheckedNames.has(c.item)),
		diagnostics: changes.filter((c) => c.verdict === "diagnostic"),
		unchecked,
	};
}

/** The served definition and name surface, with opt-in skipped-section diagnostics. */
export async function fetchServerSchema(
	serverUrl: string,
	dbName: string,
	onSkippedSection?: (kind: string) => void,
): Promise<{ readonly url: string; readonly schema: unknown; readonly surface: SchemaSurface }> {
	const url = `${serverUrl}/v1/database/${dbName}/schema?version=10`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Schema fetch failed: ${res.status} ${res.statusText}`);
	const schema: unknown = await res.json();
	return { url, schema, surface: parseServerSurface(schema, url, onSkippedSection) };
}

/**
 * Fetch the live schema from the SpacetimeDB HTTP endpoint and return the
 * name surface the runtime gate can compare. connect() also compares row and
 * argument shapes ({@link compareServedShape}); this name-only helper stays for
 * callers that need just the inventory.
 */
export async function fetchServerSurface(
	serverUrl: string,
	dbName: string,
	onSkippedSection?: (kind: string) => void,
): Promise<SchemaSurface> {
	return (await fetchServerSchema(serverUrl, dbName, onSkippedSection)).surface;
}
