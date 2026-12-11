// `sk seed`: load compiled world manifests into a running world module.
//
// A seed root is a manifest file, or a directory holding `manifest.toml`. Each
// root is flattened with its `[[include]]` fragments into one TOML document
// and sent as ONE whole-manifest apply over the websocket connection. The HTTP
// call route is not used: its body limit refuses a large ruleset manifest.
//
// Session owns reducer dispatch and verdict observation; the CLI flattens files
// and supplies the resolved connection and credential.

import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";

import { parse as parseToml } from "smol-toml";

import { openWorldBinding, createWorldSeedPort, type AuthoredEntityKeysRead, type WorldManifestApplyResult } from "@spellkave/host";
import { validateLocalCredential, localCredentialLeaseDeadline } from "@spellkave/host/node";

import { OperationError } from "@spellkave/tool-contracts/operation";
import { UsageError } from "./args.ts";
import { readBundleBodies } from "./bundle.ts";

/** The apply seam: one whole manifest in, the server's verdict out. */
export interface SeedTarget {
	applyWorldManifest(toml: string, options: SeedApplyOptions): Promise<WorldManifestApplyResult>;
	/** Authored entity keys the world holds for each bundle, read before a root is sent. */
	readAuthoredEntityKeys(bundleIds: readonly string[]): Promise<AuthoredEntityKeysRead>;
	close(): void | Promise<void>;
}

export interface SeedApplyOptions {
	/** Shown in a watchdog error so a stuck apply names its root. */
	label: string;
	/** An "already applied" refusal counts as success. */
	tolerateAlreadyApplied: boolean;
	/** Optional cooperative cancellation supplied by native invocations. */
	signal?: AbortSignal;
}

/** Injection point for tests: takes the already resolved connection. */
export type ConnectSeed = (resolved: {
	url: string;
	db: string;
	token?: string;
}, options?: { readonly signal: AbortSignal }) => Promise<SeedTarget>;

/** One root, read from disk and ready to send. */
export interface FlattenedSeedRoot {
	/** The root as the caller wrote it. */
	root: string;
	/** The resolved root manifest file. */
	manifestPath: string;
	/** Include paths as declared by the root, in order. */
	includes: string[];
	/** The exact text that is sent. */
	toml: string;
	bytes: number;
	/** SHA-256 of the sent text. The server seals its own digest after it resolves macros. */
	sha256: string;
}

function manifestPathFor(root: string): string {
	const path = resolve(root);
	let isDirectory: boolean;
	try {
		isDirectory = statSync(path).isDirectory();
	} catch {
		throw new UsageError(`sk seed: cannot read seed root ${JSON.stringify(root)}.`);
	}
	return isDirectory ? join(path, "manifest.toml") : path;
}

/**
 * Read a root and its `[[include]]` fragments into the one document the
 * server receives. The root stays verbatim and first: it carries the only
 * schema header, and nested tables in a fragment bind to the root's rows.
 */
export async function flattenSeedRoot(root: string): Promise<FlattenedSeedRoot> {
	const manifestPath = manifestPathFor(root);
	let bundle: Awaited<ReturnType<typeof readBundleBodies>>;
	try {
		bundle = await readBundleBodies(manifestPath);
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new UsageError(`sk seed: cannot read seed root ${JSON.stringify(root)}: ${detail}`);
	}
	if (bundle.missing.length > 0) {
		throw new UsageError(
			`sk seed: ${JSON.stringify(root)} names include files that do not exist: ${bundle.missing.join(", ")}.`,
		);
	}
	if (bundle.fragmentErrors.length > 0) {
		const first = bundle.fragmentErrors[0] as { path: string; message: string };
		throw new UsageError(
			`sk seed: ${JSON.stringify(root)} has an include that cannot be read: ${first.path}: ${first.message}`,
		);
	}
	const toml = [bundle.rootToml, ...bundle.bodies].join("\n\n");
	return {
		root,
		manifestPath,
		includes: bundle.included,
		toml,
		bytes: Buffer.byteLength(toml, "utf8"),
		sha256: createHash("sha256").update(toml, "utf8").digest("hex"),
	};
}

/** Production connector: one actorless session owner for the whole seed run. */
export const connectSeedTarget: ConnectSeed = async (resolved, options) => {
	if (options?.signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
	const token = validateLocalCredential(resolved.token);
	const world = await openWorldBinding({ url: resolved.url, db: resolved.db }, {
		token, leaseExpiresAt: localCredentialLeaseDeadline(token),
		// Fresh worlds need only this public catalog before manifest observation.
		readerManifests: [{ requiredTables: ["mod_bundle"] }],
	});
	let closed = false;
	const close = () => {
		if (closed) return; closed = true;
		options?.signal.removeEventListener("abort", close); world.close();
	};
	options?.signal.addEventListener("abort", close, { once: true });
	if (options?.signal.aborted) { close(); throw new OperationError("aborted", "Operation cancelled."); }
	try {
		const target = await createWorldSeedPort(world, { token });
		return {
			applyWorldManifest: (toml, args) => target.applyWorldManifest(toml, args),
			readAuthoredEntityKeys: (bundleIds) => target.readAuthoredEntityKeys(bundleIds),
			close,
		};
	} catch (error) { close(); throw error; }
};

export interface SeedArgs {
	roots: string[];
	dryRun: boolean;
	tolerateApplied: boolean;
	replace: boolean;
}

export function parseSeedArgs(argv: string[]): SeedArgs {
	const roots: string[] = [];
	let dryRun = false;
	let tolerateApplied = false;
	let replace = false;
	for (const token of argv) {
		if (token === "--dry-run") dryRun = true;
		else if (token === "--tolerate-applied") tolerateApplied = true;
		else if (token === "--replace") replace = true;
		else if (token.startsWith("--")) throw new UsageError(`sk seed: unknown flag ${token}.`);
		else roots.push(token);
	}
	if (roots.length === 0) {
		throw new UsageError(
			"sk seed: requires at least one seed root (a manifest file or a directory with manifest.toml).",
		);
	}
	return { roots, dryRun, tolerateApplied, replace };
}

export interface SeedRootRecord {
	kind: "seed_root";
	root: string;
	includes: number;
	bytes: number;
	sha256: string;
	status: "planned" | "applied" | "already_applied" | "failed";
	/** The digest the server sealed, when it reported one. */
	digest?: string;
	detail?: string;
	code?: string;
}

export interface SeedRunResult {
	ok: boolean;
	roots: SeedRootRecord[];
}

function rootRecord(
	flat: FlattenedSeedRoot,
	status: SeedRootRecord["status"],
	extra: Partial<SeedRootRecord> = {},
): SeedRootRecord {
	return {
		kind: "seed_root",
		root: flat.root,
		includes: flat.includes.length,
		bytes: flat.bytes,
		sha256: flat.sha256,
		status,
		...extra,
	};
}

/** `code` of a root refused because the world holds entities the root does not list. */
export const SEED_ENTITIES_MISSING = "seed_entities_missing";
/** `code` of a root refused because the world's entities could not be read. */
export const SEED_LOSS_CHECK_UNAVAILABLE = "seed_loss_check_unavailable";
const LISTED_KEYS = 5;

/**
 * A whole-manifest apply first deletes every authored entity of each bundle the
 * root declares, then writes the root's rows. Refuse the root when the world
 * holds an entity key the root's `entities` rows do not list.
 */
async function lossRefusal(
	target: SeedTarget,
	flat: FlattenedSeedRoot,
): Promise<Pick<SeedRootRecord, "code" | "detail"> | undefined> {
	const bypass = "Run again with --replace to seed it anyway.";
	let manifest: Record<string, unknown>;
	try {
		manifest = parseToml(flat.toml) as Record<string, unknown>;
	} catch (error) {
		const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
		return { code: SEED_LOSS_CHECK_UNAVAILABLE,
			detail: `Could not check what this root would delete: its TOML could not be read (${reason}). ${bypass}` };
	}
	const rows = (kind: string): Record<string, unknown>[] =>
		Array.isArray(manifest[kind]) ? (manifest[kind] as Record<string, unknown>[]) : [];
	const bundleIds = [...new Set(rows("bundles").map((row) => row.bundle_id).filter((id): id is string => typeof id === "string"))];
	if (bundleIds.length === 0) return undefined;
	const listed = new Set(rows("entities").map((row) => row.entity_key).filter((key): key is string => typeof key === "string"));
	const read = await target.readAuthoredEntityKeys(bundleIds);
	if (!read.available)
		return { code: SEED_LOSS_CHECK_UNAVAILABLE,
			detail: `Could not check which entities the world holds for ${bundleIds.map((id) => JSON.stringify(id)).join(", ")}: ${read.reason}. ` +
				`A seed replaces each bundle it names and may delete entities. ${bypass}` };
	const losses: string[] = [];
	for (const bundleId of bundleIds) {
		const missing = (read.keys[bundleId] ?? []).filter((key) => !listed.has(key));
		if (missing.length === 0) continue;
		const shown = missing.slice(0, LISTED_KEYS).join(", ");
		const more = missing.length > LISTED_KEYS ? ` and ${missing.length - LISTED_KEYS} more` : "";
		losses.push(`bundle ${JSON.stringify(bundleId)}: ${missing.length} ${missing.length === 1 ? "entity" : "entities"} (${shown}${more})`);
	}
	if (losses.length === 0) return undefined;
	return { code: SEED_ENTITIES_MISSING,
		detail: `Seeding this root would delete entities the world holds but the root does not list: ${losses.join("; ")}. ` +
			`A seed replaces each bundle it names. Add the missing entities to the root, or run again with --replace to delete them.` };
}

/**
 * Apply the flattened roots in the given order and stop at the first refusal:
 * a later root usually depends on the earlier one. Unless `replace` is set, a
 * root that would delete authored entities is refused before it is sent.
 */
export async function applySeedRoots(
	target: SeedTarget,
	roots: readonly FlattenedSeedRoot[],
	options: { tolerateApplied: boolean; replace?: boolean; onRoot?: (record: SeedRootRecord) => void; signal?: AbortSignal },
): Promise<SeedRunResult> {
	const records: SeedRootRecord[] = [];
	const push = (record: SeedRootRecord): void => {
		records.push(record);
		options.onRoot?.(record);
	};
	for (const flat of roots) {
		options.signal?.throwIfAborted();
		const refusal = options.replace === true ? undefined : await lossRefusal(target, flat);
		if (refusal !== undefined) {
			const earlier = records.length === 0 ? "" : ` Earlier roots in this run stay applied.`;
			push(rootRecord(flat, "failed", { code: refusal.code, detail: `${refusal.detail} Nothing was sent for this root.${earlier}` }));
			return { ok: false, roots: records };
		}
		options.signal?.throwIfAborted();
		const result = await target.applyWorldManifest(flat.toml, {
			label: `sk seed ${flat.root}`,
			tolerateAlreadyApplied: options.tolerateApplied,
			...(options.signal ? { signal: options.signal } : {}),
		});
		if (!result.ok) {
			push(
				rootRecord(flat, "failed", {
					detail: result.detail,
					...(result.outcome?.code ? { code: result.outcome.code } : {}),
				}),
			);
			return { ok: false, roots: records };
		}
		push(
			rootRecord(flat, result.alreadyApplied === true ? "already_applied" : "applied", {
				...(result.digest === undefined ? {} : { digest: result.digest }),
			}),
		);
	}
	return { ok: true, roots: records };
}

export const SEED_USAGE =
	"sk seed <root>... [--tolerate-applied] [--replace] [--dry-run]\n\n" +
	"Load compiled world manifests into a running world module. A root is a manifest file or a\n" +
	"directory containing manifest.toml. Each root is sent with its [[include]] files as one\n" +
	"whole-manifest apply over the websocket connection. Roots are applied in the order given, so\n" +
	"name dependencies first (ruleset, then shared content, then the adventure).\n\n" +
	"A seed replaces each bundle the root names: the world first deletes every entity (player,\n" +
	"npc, item) of that bundle, then writes the root's rows. Before sending a root, sk seed reads\n" +
	"which entities the world holds for those bundles and refuses the root if any of them is\n" +
	"missing from its [[entities]] rows. A first seed and a re-seed that keeps every entity pass.\n\n" +
	"The world is the author connection: --profile <name>, else SPELLKAVE_URL and SPELLKAVE_DB,\n" +
	"else the current context (`sk config view` shows which). The connection's identity needs the\n" +
	"right to apply a world manifest; on a fresh local module that is the publishing identity.\n" +
	"Reading the world's entities also needs that publishing identity.\n\n" +
	"  --dry-run            read and flatten every root, report size and hash, connect to nothing;\n" +
	"                       the entity check needs the world, so it does not run\n" +
	"  --tolerate-applied   a root the world has already sealed counts as success\n" +
	"  --replace            skip the entity check and delete what the root does not list\n\n" +
	"All roots are read before the first one is sent; an unreadable root or a missing include\n" +
	"stops the run with nothing applied. The run stops at the first root that is refused; earlier\n" +
	"roots stay applied. Output: one seed_root record per root, then one seed_result record. A\n" +
	"root refused by the entity check is a failed record with code seed_entities_missing, or\n" +
	"seed_loss_check_unavailable when the world's entities could not be read.\n\n" +
	"Exit: 0 every root applied, 2 a root was refused, 1 usage, input or connection failure.";
