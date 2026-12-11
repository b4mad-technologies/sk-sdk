// embedded-manifest: {"category": "production_manifest_constructor", "rationale": "Local persistence constructs schema envelopes for bundle headers, fragments and empty workspaces."}
/** Node-owned local-folder implementation of the transport-neutral AUTHOR target. */
import { realpathSync, statSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
	type AuthorTarget,
	type AuthorTargetApplyResult,
	entityMentionFields,
	type ManifestRow,
	newFatalDiagnostics,
	planEntityRemoval,
	withoutRedundantScaffoldBundles,
} from "@spellkave/author-tools";
import type { FilesystemPort } from "@spellkave/tool-contracts/runtime";
import {
	type Diagnostic,
	inspectManifest,
	loadBundleChainDetailed,
	ROW_KIND_NATURAL_KEY,
	renderSchemaManifest,
	validateManifestToml,
	withRootApplyset,
} from "@spellkave/world-manifest";
import { nodeFilesystem } from "../filesystem.ts";

export interface LocalAuthorTargetOptions {
	fixturesRoot?: string;
	/** Scratch TOML supplies bundle dependencies until the root is first written. */
	readPendingManifest?: () => string | null;
	/** Explicit bundle-ID to manifest paths; unlisted IDs use the fixture-root layout. */
	dependencyManifests?: Readonly<Record<string, string>>;
	warn?: (warning: string) => void;
	filesystem?: FilesystemPort;
}
export class LocalAuthorTargetDirectoryError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "LocalAuthorTargetDirectoryError";
	}
}
/** A dependency path could not be resolved; callers can offer configuration recovery. */
export class LocalAuthorDependencyError extends Error {
	constructor(
		readonly bundleId: string,
		readonly manifestPath: string,
		message: string,
		options?: ErrorOptions,
	) {
		super(message, options);
		this.name = "LocalAuthorDependencyError";
	}
}
export interface ResolveLocalAuthorTargetOptions extends LocalAuthorTargetOptions {}
export interface ResolvedLocalAuthorTarget {
	target: AuthorTarget;
	dir: string;
}
const rowsOfKind = (manifest: Record<string, unknown>, rowKind: string): ManifestRow[] =>
	Array.isArray(manifest[rowKind]) ? (manifest[rowKind] as ManifestRow[]) : [];

const sameRow = (a: ManifestRow, b: ManifestRow): boolean => {
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
	return [...keys].every((field) => JSON.stringify(a[field]) === JSON.stringify(b[field]));
};

const APPLYSET_NAME = /^[a-z0-9][a-z0-9._-]*$/;

/** The applyset for a root being created: its only bundle's id, when that is a valid name. */
const newRootApplyset = (manifest: Record<string, unknown>): string | undefined => {
	if (typeof manifest.applyset === "string") return undefined;
	const bundles = rowsOfKind(manifest, "bundles");
	const id = bundles.length === 1 ? bundles[0]?.bundle_id : undefined;
	return typeof id === "string" && APPLYSET_NAME.test(id) ? id : undefined;
};

const metadataAttachmentIdentity = (row: ManifestRow): string | undefined => {
	const fields = ["target_kind", "target_ref", "namespace", "bundle_id"];
	if (!fields.every((field) => typeof row[field] === "string")) return undefined;
	return JSON.stringify(fields.map((field) => row[field]));
};

const metadataNamespaceIdentity = (row: ManifestRow): string | undefined => {
	if (typeof row.namespace !== "string" || typeof row.bundle_id !== "string") return undefined;
	return JSON.stringify([row.namespace, row.bundle_id]);
};

export function createLocalAuthorTarget(
	dir: string,
	options: LocalAuthorTargetOptions = {},
): AuthorTarget {
	const filesystem = options.filesystem ?? nodeFilesystem;
	const fileTarget = dir.endsWith(".toml") || (filesystem.exists(dir) && filesystem.isFile(dir));
	const bundleDir = fileTarget ? filesystem.dirname(dir) : dir;
	const rootPath = fileTarget ? dir : filesystem.join(dir, "manifest.toml");
	const fixturesRoot = options.fixturesRoot ?? filesystem.dirname(bundleDir);
	let cache: Record<string, unknown> | undefined;
	const resolveDependency = (bundleId: string): string => {
		const mapped = Object.hasOwn(options.dependencyManifests ?? {}, bundleId)
			? options.dependencyManifests?.[bundleId]
			: undefined;
		const dependencyPath = mapped ?? filesystem.join(fixturesRoot, bundleId, "manifest.toml");
		if (mapped?.startsWith("~")) {
			throw new LocalAuthorDependencyError(
				bundleId,
				dependencyPath,
				`dependency '${bundleId}': literal ~ paths are not expanded; use an absolute path instead: ${mapped}`,
			);
		}
		try {
			if (!filesystem.exists(dependencyPath)) {
				throw new LocalAuthorDependencyError(
					bundleId,
					dependencyPath,
					`dependency '${bundleId}' manifest not found: ${dependencyPath}`,
				);
			}
		} catch (error) {
			if (error instanceof LocalAuthorDependencyError) throw error;
			throw new LocalAuthorDependencyError(
				bundleId,
				dependencyPath,
				`dependency '${bundleId}' manifest is not readable: ${dependencyPath}: ${error instanceof Error ? error.message : String(error)}`,
				{ cause: error },
			);
		}
		return dependencyPath;
	};
	// The closure cache is reused only while every file it was read from is unchanged, so a
	// root or dependency edited between calls is read again before anything relies on it.
	let pendingBundles: string | undefined;
	let cacheInputs: string[] = [];
	let cacheStamp = "";
	const stampOf = (paths: string[]) =>
		paths
			.map((path) => {
				try {
					const stat = statSync(path);
					return `${path}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
				} catch {
					return `${path}:missing`;
				}
			})
			.join("\n");
	const load = (rootManifestText?: string) => {
		const loaded = loadBundleChainDetailed({
			rootManifestPath: rootPath,
			...(rootManifestText === undefined ? {} : { rootManifestText }),
			resolveDependency,
		});
		cacheInputs = loaded.sources.flatMap((source) => [
			source.manifestPath,
			...source.includes.map((include) => include.resolvedPath),
		]);
		cacheStamp = stampOf(cacheInputs);
		return loaded.manifest;
	};
	const chain = () => {
		if (cache !== undefined && stampOf(cacheInputs) !== cacheStamp) cache = undefined;
		if (filesystem.exists(rootPath)) {
			if (pendingBundles !== undefined) {
				cache = undefined;
				pendingBundles = undefined;
			}
			cache ??= load();
			return cache;
		}
		const pending = options.readPendingManifest?.();
		// Only headers are needed: scratch rows are already checked by the verbs.
		// Key the cache by headers so defining/changing depends_on takes effect
		// without reloading dependencies for every added scratch row.
		const headers = pending
			? rowsOfKind(inspectManifest(pending).manifest as Record<string, unknown>, "bundles")
			: [];
		const headerText = renderSchemaManifest({ schema_version: "1.0.0", bundles: headers });
		if (pendingBundles !== headerText) {
			cache = undefined;
			pendingBundles = headerText;
		}
		if (cache === undefined && headers.length === 0) {
			cacheInputs = [];
			cacheStamp = "";
		}
		cache ??= headers.length === 0 ? { schema_version: "1.0.0" } : load(headerText);
		return cache;
	};
	const ownManifest = () =>
		filesystem.exists(rootPath)
			? (inspectManifest(filesystem.readText(rootPath)).manifest as Record<string, unknown>)
			: { schema_version: "1.0.0" };
	const readIncludes = (manifest: Record<string, unknown>) =>
		rowsOfKind(manifest, "include").map((include) => {
			const path = String(include.path);
			return {
				path,
				manifest: inspectManifest(
					renderSchemaManifest({ schema_version: "1.0.0" }) +
						filesystem.readText(filesystem.resolve(bundleDir, path)),
				).manifest as Record<string, unknown>,
			};
		});
	/**
	 * Merge a delta into a root manifest the way an apply does, without writing: rows upsert by
	 * natural key, include-owned rows must match their include, metadata keys replace.
	 */
	const mergeDelta = (
		base: Record<string, unknown>,
		delta: Record<string, unknown>,
		fragments: { path: string; manifest: Record<string, unknown> }[],
	): { merged: Record<string, unknown> } | { detail: string } => {
		const merged = { ...base };
		if (delta.metadata !== undefined) {
			if (
				delta.metadata === null ||
				typeof delta.metadata !== "object" ||
				Array.isArray(delta.metadata)
			)
				return { detail: "local target: manifest metadata must be an object." };
			const existing = merged.metadata;
			if (
				existing !== undefined &&
				(existing === null || typeof existing !== "object" || Array.isArray(existing))
			)
				return {
					detail: "local target: existing manifest metadata must be an object.",
				};
			// Root metadata is owned by the local root only. A delta replaces named
			// top-level keys but never merges dependency metadata into this file.
			merged.metadata = {
				...(existing as Record<string, unknown> | undefined),
				...delta.metadata,
			};
		}
		for (const [table, rows] of Object.entries(delta)) {
			if (!Array.isArray(rows)) continue;
			const key = ROW_KIND_NATURAL_KEY[table];
			const existing = [...rowsOfKind(merged, table)];
			for (const row of rows as ManifestRow[]) {
				if (table === "metadata_namespaces") {
					const foreignOwner = [...existing, ...rowsOfKind(chain(), "metadata_namespaces")].find(
						(item) => item.namespace === row.namespace && item.bundle_id !== row.bundle_id,
					);
					if (foreignOwner !== undefined)
						return {
							detail: `local target: namespace '${String(row.namespace)}' is already owned by bundle '${String(foreignOwner.bundle_id)}'.`,
						};
				}
				const specialIdentity =
					table === "metadata_attachments"
						? metadataAttachmentIdentity(row)
						: table === "metadata_namespaces"
							? metadataNamespaceIdentity(row)
							: undefined;
				const includeOwner = fragments.find(({ manifest }) =>
					rowsOfKind(manifest, table).some((item) =>
						key !== undefined
							? item[key] === row[key]
							: specialIdentity !== undefined
								? (table === "metadata_attachments"
										? metadataAttachmentIdentity(item)
										: metadataNamespaceIdentity(item)) === specialIdentity
								: isDeepStrictEqual(item, row),
					),
				);
				if (includeOwner !== undefined) {
					if (
						rowsOfKind(includeOwner.manifest, table).some((item) => isDeepStrictEqual(item, row))
					)
						continue;
					return {
						detail: `local target: ${table} row '${String(key === undefined ? specialIdentity : row[key])}' is owned by include '${includeOwner.path}'; edit that file. No files were written.`,
					};
				}
				if (table === "entity_containment") {
					// An item has one container: the new row replaces every earlier row
					// of the item, as a repeat stow does in the scratch.
					for (let i = existing.length - 1; i >= 0; i--)
						if (existing[i]?.entity_key === row.entity_key) existing.splice(i, 1);
					existing.push(row);
					continue;
				}
				const matches =
					specialIdentity === undefined
						? []
						: existing
								.map((item, index) => ({ item, index }))
								.filter(({ item }) =>
									table === "metadata_attachments"
										? metadataAttachmentIdentity(item) === specialIdentity
										: metadataNamespaceIdentity(item) === specialIdentity,
								);
				if (matches.length > 1)
					return {
						detail: `local target: ambiguous ${table} identity; repair duplicate rows before applying.`,
					};
				const index =
					matches.length === 1
						? (matches[0]?.index ?? -1)
						: key === undefined
							? -1
							: existing.findIndex((item) => item[key] === row[key]);
				if (index >= 0) existing[index] = row;
				// A keyless row cannot upsert, and the scratch re-sends every row on
				// each flush: skip an exact copy instead of appending it again
				// (sk-jay0.3.26.23).
				else if (
					key === undefined &&
					specialIdentity === undefined &&
					existing.some((item) => sameRow(item, row))
				)
					continue;
				else existing.push(row);
			}
			merged[table] = existing;
		}
		return { merged };
	};
	const validateLocal = (
		merged: Record<string, unknown>,
		applyset?: string,
	): {
		rendered: string;
		detail?: string;
		fatal: Diagnostic[];
		/** The merged closure that was validated, when it could be built. */
		closure?: Record<string, unknown>;
		/** Files read besides the root itself: dependency manifests and includes. */
		inputs: string[];
	} => {
		const rendered =
			applyset === undefined
				? renderSchemaManifest(merged)
				: withRootApplyset(renderSchemaManifest(merged), applyset);
		// Validate the pending root, its includes and dependency closure before
		// writing. A missing dependency keeps the local-bundle diagnostic fallback
		// for the validator's implicit core exemption.
		let closure = rendered;
		let closureManifest: Record<string, unknown>;
		let inputs: string[] = [];
		try {
			const loaded = loadBundleChainDetailed({
				rootManifestPath: rootPath,
				rootManifestText: rendered,
				resolveDependency,
			});
			closureManifest = loaded.manifest;
			inputs = loaded.sources.flatMap((source, index) => [
				...(index === loaded.sources.length - 1 ? [] : [source.manifestPath]),
				...source.includes.map((include) => include.resolvedPath),
			]);
			closure = renderSchemaManifest(closureManifest);
		} catch (error) {
			// Only `core` may be absent: the validator carries its vocabulary.
			// World epoch 3 validation treats any other unknown dependency as an
			// external bundle, so a missing one must be refused here.
			if (!(error instanceof LocalAuthorDependencyError) || error.bundleId !== "core")
				return {
					rendered,
					fatal: [],
					inputs,
					detail: `local target: ${error instanceof Error ? error.message : String(error)}`,
				};
			// Local includes must still participate in the fallback check.
			const local = { ...merged };
			const includes = readIncludes(merged);
			// Without the closure, the includes and the direct dependencies that exist are what
			// it would read.
			inputs = [
				...rowsOfKind(merged, "include").map((include) =>
					filesystem.resolve(bundleDir, String(include.path)),
				),
				...rowsOfKind(merged, "bundles")
					.flatMap((row) => (Array.isArray(row.depends_on) ? row.depends_on : []))
					.filter((id): id is string => typeof id === "string" && id !== "core")
					.flatMap((id) => {
						try {
							return [resolveDependency(id)];
						} catch {
							return [];
						}
					}),
			];
			for (const { manifest } of includes) {
				for (const [kind, rows] of Object.entries(manifest)) {
					if (Array.isArray(rows) && kind !== "include")
						local[kind] = [...rowsOfKind(local, kind), ...rows];
				}
			}
			closureManifest = local;
			closure = renderSchemaManifest(local);
		}
		const fatal = validateManifestToml(closure).filter(
			(diagnostic) => diagnostic.severity === "fatal",
		);
		if (fatal.length > 0)
			return {
				rendered,
				fatal,
				closure: closureManifest,
				inputs,
				detail: fatal.map((d) => `${d.code}: ${d.message} (${d.path})`).join("; "),
			};
		return { rendered, fatal, closure: closureManifest, inputs };
	};
	/**
	 * The local apply without its write: parse `toml`, merge it into `base` the way an apply
	 * does, and validate the root, its includes, its dependencies and the delta together.
	 * applyBatch writes what this returns; removeEntity runs it on the state before and after
	 * a planned removal. `detail` is set whenever the apply would refuse.
	 */
	const previewApply = (
		base: Record<string, unknown>,
		toml: string,
	): {
		rendered?: string;
		applyset?: string;
		fatal: Diagnostic[];
		detail?: string;
		closure?: Record<string, unknown>;
		inputs: string[];
	} => {
		let delta: Record<string, unknown>;
		try {
			delta = inspectManifest(toml).manifest as Record<string, unknown>;
		} catch (error) {
			return {
				fatal: [],
				inputs: [],
				detail: `local target: could not parse delta TOML: ${String(error)}`,
			};
		}
		// Only the root is rewritten. Preserve fragment bytes and refuse an edit
		// to an include-owned row rather than writing a second copy in the root.
		let fragments: { path: string; manifest: Record<string, unknown> }[];
		try {
			fragments = readIncludes(base);
		} catch (error) {
			return { fatal: [], inputs: [], detail: `local target: could not read include: ${String(error)}` };
		}
		const mergedDelta = mergeDelta(base, delta, fragments);
		if ("detail" in mergedDelta) return { fatal: [], inputs: [], detail: mergedDelta.detail };
		// A new root is named after its single bundle (ADR-0145 D-1), as every
		// generator names its root, so a caller can resolve the fixture paths.
		// An existing root keeps whatever applyset it has, or none.
		const applyset = filesystem.exists(rootPath)
			? undefined
			: newRootApplyset(mergedDelta.merged);
		return { ...validateLocal(mergedDelta.merged, applyset), applyset };
	};
	/** Apply `toml` against the closure read since the caller cleared the cache. */
	const applyRead = (toml: string): AuthorTargetApplyResult => {
		const { rendered, applyset, detail } = previewApply(ownManifest(), toml);
		if (detail !== undefined || rendered === undefined)
			return { ok: false, detail: detail ?? "local target: nothing to write." };
		filesystem.ensureDirectory(filesystem.dirname(rootPath));
		filesystem.writeText(rootPath, rendered);
		cache = undefined;
		return applyset === undefined ? { ok: true } : { ok: true, applyset };
	};
	const self: AuthorTarget = {
		kind: "local",
		resolveRef(rowKind, id) {
			const key = ROW_KIND_NATURAL_KEY[rowKind];
			return key !== undefined && rowsOfKind(chain(), rowKind).some((row) => row[key] === id);
		},
		lookup(rowKind, filter) {
			const rows = rowsOfKind(chain(), rowKind);
			// perf(world-author, sk-jay0.7.23.35): an unfiltered call returns the
			// SAME array reference every time (until `applyBatch` invalidates
			// `cache` and `chain()` rebuilds it) instead of a fresh `.filter()`
			// copy of identical elements. Read-only callers (verified: no
			// `.push`/`.splice`/index-assignment on a `lookup()` result anywhere
			// in the tree) are unaffected. Measured (sk-jay0.7.23.35 profiling):
			// this alone is a small slice of `commitOrReport`'s target-aware cost
			// (`augmentForValidation`'s own diff is ~10% of a call;
			// `renderSchemaManifest`+`validateManifestToml` over the augmented
			// manifest dominate) — kept as a no-regret optimization and as the
			// stable-reference building block a future caller-side cache (or a
			// narrower augmentation) can key on, not a fix by itself.
			return filter?.bundle === undefined
				? rows
				: rows.filter((row) => row.bundle_id === filter.bundle);
		},
		ownRows(rowKind) {
			return rowsOfKind(ownManifest(), rowKind);
		},
		async removeEntity(entityKey, workspace) {
			const beforeRoot = filesystem.exists(rootPath) ? filesystem.readText(rootPath) : null;
			const beforeScratch = workspace.readToml();
			try {
				const root = ownManifest();
				const scratch = beforeScratch?.trim()
					? (inspectManifest(beforeScratch).manifest as Record<string, unknown>)
					: { schema_version: "1.0.0" };
				if (rowsOfKind(scratch, "include").length > 0)
					return {
						ok: false,
						detail:
							"local target: remove_entity requires a flat scratch; its include files were left unchanged.",
					};
				// Plan without the reference refusals first: they matter only when the entity is
				// really gone afterwards, which the planned closure answers.
				const rootPlan = planEntityRemoval(root, entityKey, { refuseReferences: false });
				const scratchPlan = planEntityRemoval(scratch, entityKey, { refuseReferences: false });
				const rootChanged = Object.keys(rootPlan.removed).length > 0;
				const scratchChanged = Object.keys(scratchPlan.removed).length > 0;
				const ownsEntity = [
					...rowsOfKind(root, "entities"),
					...rowsOfKind(scratch, "entities"),
				].some((row) => row.entity_key === entityKey);
				if (!ownsEntity && (rootChanged || scratchChanged))
					return {
						ok: false,
						detail: `local target: entity '${entityKey}' is not authored in the root or scratch; dependent rows were left unchanged.`,
					};
				const fragments = readIncludes(root);
				const owningInclude = fragments.find((fragment) =>
					rowsOfKind(fragment.manifest, "entities").some((row) => row.entity_key === entityKey),
				);
				if (owningInclude !== undefined)
					return {
						ok: false,
						detail: `local target: '${entityKey}' is owned by include '${owningInclude.path}'; edit that file. No files were written.`,
					};
				// The authority on what would dangle is the apply itself: the scratch, stripped of
				// scaffold headers the target has as the apply tool strips them, merged into the
				// root, its includes and dependencies, before and after the removal. The closure is
				// read afresh, as the next apply reads it.
				cache = undefined;
				const asApplied = (manifest: Record<string, unknown>) =>
					withoutRedundantScaffoldBundles(renderSchemaManifest(manifest), self);
				const before = previewApply(root, asApplied(scratch));
				const after = previewApply(rootPlan.manifest, asApplied(scratchPlan.manifest));
				// A file this removal writes must not also be read as an include or dependency:
				// the previews read its old bytes there.
				const canonical = (path: string) => {
					try {
						return realpathSync(path);
					} catch {
						return filesystem.resolve(path);
					}
				};
				let rootClosureInputs: string[] = [];
				try {
					chain();
					rootClosureInputs = cacheInputs.filter((path) => canonical(path) !== canonical(rootPath));
				} catch {
					// The previews report a closure that cannot be loaded.
				}
				const read = new Set(
					[...before.inputs, ...after.inputs, ...rootClosureInputs].map(canonical),
				);
				const written = [
					...(rootChanged ? [rootPath] : []),
					...(scratchChanged ? [workspace.filePath?.()].filter((path) => path !== undefined) : []),
				];
				const aliased = written.find((path) => read.has(canonical(path)));
				if (aliased !== undefined)
					return {
						ok: false,
						detail: `local target: cannot remove '${entityKey}': '${aliased}' would be written and is also read as an include or dependency; no files were written.`,
					};
				if (after.detail !== undefined && after.fatal.length === 0)
					return { ok: false, detail: `${after.detail} Nothing was removed.` };
				const stillDefined = rowsOfKind(after.closure ?? {}, "entities").some(
					(row) => row.entity_key === entityKey,
				);
				if (!stillDefined) {
					for (const fragment of fragments) {
						const referenced = Object.entries(fragment.manifest).some(
							([kind, rows]) =>
								Array.isArray(rows) &&
								rows.some((row) => entityMentionFields(kind, row, entityKey).length > 0),
						);
						if (referenced)
							return {
								ok: false,
								detail: `local target: '${entityKey}' is referenced by include '${fragment.path}'; edit that file. No files were written.`,
							};
					}
					const detail =
						planEntityRemoval(root, entityKey).detail ?? planEntityRemoval(scratch, entityKey).detail;
					if (detail !== undefined) return { ok: false, detail };
				}
				const added = newFatalDiagnostics(before.fatal, after.fatal);
				if (added.length > 0)
					return {
						ok: false,
						detail:
							`local target: cannot remove '${entityKey}': applying the scratch to the root, its includes and ` +
							`dependencies would fail validation; no files were written. ${added.map((d) => `${d.code}: ${d.message} (${d.path})`).join("; ")}`,
					};
				const nextRoot = rootChanged ? renderSchemaManifest(rootPlan.manifest) : null;
				const nextScratch = scratchChanged ? renderSchemaManifest(scratchPlan.manifest) : null;
				// Validate both plans before persistence. Restore prior bytes if either
				// host write fails; include files never enter this write set.
				let scratchAttempted = false;
				let rootAttempted = false;
				try {
					if (nextScratch !== null) {
						scratchAttempted = true;
						workspace.writeToml(nextScratch);
					}
					if (nextRoot !== null) {
						rootAttempted = true;
						filesystem.writeText(rootPath, nextRoot);
					}
				} catch (error) {
					const failures: string[] = [];
					if (beforeScratch !== null && scratchAttempted) {
						try {
							workspace.writeToml(beforeScratch);
						} catch {
							failures.push("scratch restore failed");
						}
					}
					if (beforeRoot !== null && rootAttempted) {
						try {
							filesystem.writeText(rootPath, beforeRoot);
						} catch {
							failures.push("root restore failed");
						}
					}
					return {
						ok: false,
						detail: `local target: removal write failed: ${String(error)}${failures.length ? `; ${failures.join("; ")}` : "; previous content restored"}`,
					};
				}
				cache = undefined;
				return { ok: true, removed: { root: rootPlan.removed, workspace: scratchPlan.removed } };
			} catch (error) {
				return { ok: false, detail: `local target: could not prepare removal: ${String(error)}` };
			}
		},
		async applyScratch(toml) {
			// Strip the scaffold headers against the closure as read now, in this same call.
			cache = undefined;
			return applyRead(withoutRedundantScaffoldBundles(toml, self));
		},
		async applyBatch(toml) {
			cache = undefined;
			return applyRead(toml);
		},
	};
	return self;
}

export function resolveLocalAuthorTarget(
	dir: string,
	options: ResolveLocalAuthorTargetOptions = {},
): ResolvedLocalAuthorTarget {
	if (dir.trim().length === 0)
		throw new LocalAuthorTargetDirectoryError("local author target dir must be a non-empty path.");
	const filesystem = options.filesystem ?? nodeFilesystem;
	const resolvedDir = filesystem.resolve(dir);
	return {
		dir: resolvedDir,
		target: createLocalAuthorTarget(resolvedDir, {
			...options,
			fixturesRoot:
				options.fixturesRoot === undefined ? undefined : filesystem.resolve(options.fixturesRoot),
			filesystem,
		}),
	};
}
