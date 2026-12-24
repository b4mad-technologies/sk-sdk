/** Transport-neutral AUTHOR target contract; host adapters own concrete I/O. */
export interface AuthorSnapshotDb {
	readonly [table: string]: unknown;
}
/**
 * Host-neutral manifest-shaped row exposed by an authoring target lookup.
 */
export type ManifestRow = Record<string, unknown>;
/**
 * Optional bundle restriction passed to an authoring target lookup.
 */
export interface AuthorTargetLookupFilter {
	bundle?: string;
}
/**
 * Batch-apply outcome with optional detail and the applyset selected by a newly created local
 * root.
 */
export interface AuthorTargetApplyResult {
	ok: boolean;
	detail?: string;
	/** Set when a local target created a new root and named its applyset. */
	applyset?: string;
}
/**
 * Apply outcome with optional counts of rows removed from the root and workspace.
 */
export interface AuthorTargetRemoveResult extends AuthorTargetApplyResult {
	removed?: { root: Record<string, number>; workspace: Record<string, number> };
}
/**
 * Host-supplied local/live lookup and mutation target. Concrete I/O and admission belong to
 * the adapter; local targets may also support entity removal.
 */
export interface AuthorTarget {
	readonly kind: "live" | "local";
	/**
	 * Capture a read view for one synchronous operation. Its lookup and resolveRef reuse
	 * that view; mutations still use the original target's freshness checks.
	 * Local snapshots observe external edits within two seconds; pass true to refresh now.
	 */
	readSnapshot?(refresh?: boolean): AuthorTarget;
	resolveRef(rowKind: string, id: string): boolean;
	lookup(rowKind: string, filter?: AuthorTargetLookupFilter): ManifestRow[];
	/**
	 * Live read-tool lookup with explicit availability: throw AuthorTargetUnreadableError
	 * when this kind cannot be read, rather than returning an unproven empty set.
	 * Rows remain caller-scoped; availability never establishes world-wide coverage.
	 * Absent: read tools use lookup. Validation and mutation paths keep using lookup.
	 */
	readRows?(rowKind: string, filter?: AuthorTargetLookupFilter): ManifestRow[];
	/**
	 * Why `readRows` can be empty for this caller although the world has rows,
	 * for example a view the server shows only to the world's operator.
	 */
	visibilityNote?(rowKind: string): string | undefined;
	applyBatch(toml: string): Promise<AuthorTargetApplyResult>;
	/**
	 * Apply a scratch workspace: drop the scaffold headers of bundles the target defines, judged
	 * against the target as read in this same call, then apply like `applyBatch`. Absent: the
	 * caller strips them with `withoutRedundantScaffoldBundles` and calls `applyBatch`.
	 */
	applyScratch?(toml: string): Promise<AuthorTargetApplyResult>;
	/**
	 * Rows of `rowKind` an apply replaces in place: a local target's root file rows. Rows outside
	 * it, such as an include's or a dependency's, are not replaced. Absent: every lookup row is.
	 */
	ownRows?(rowKind: string): ManifestRow[];
	/** Local file edit, including staged rows that would otherwise resurrect the entity. */
	removeEntity?(
		entityKey: string,
		workspace: {
			readToml(): string | null;
			writeToml(toml: string): string;
			/** The file the scratch is stored in, when it is one. */
			filePath?(): string | undefined;
		},
	): Promise<AuthorTargetRemoveResult>;
}
/**
 * Thrown by a target's `lookup`, `readRows` or `resolveRef` when it cannot be read. A write tool
 * answers it with ok false and a detail; any other error keeps its own path.
 */
export class AuthorTargetUnreadableError extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "AuthorTargetUnreadableError";
	}
}
/**
 * Direct authoring target or a getter that follows the host’s current target selection.
 */
export type AuthorTargetRef = AuthorTarget | (() => AuthorTarget | undefined);
/**
 * Resolves a direct target or getter, returning undefined when no target is configured or the
 * getter throws.
 */
export function resolveAuthorTarget(target: AuthorTargetRef | undefined): AuthorTarget | undefined {
	if (target === undefined) return undefined;
	try {
		return typeof target === "function" ? target() : target;
	} catch {
		return undefined;
	}
}
