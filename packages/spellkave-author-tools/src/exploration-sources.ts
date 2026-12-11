/**
 * The one exploration builder every host uses: each source is served by exactly one reader,
 * no source falls back to another, and a source without a reader answers which ones work.
 */
import type { ExplorationSourceKind } from "@spellkave/tool-contracts";
import { inspectManifest } from "@spellkave/world-manifest/tooling";
import type { AuthorWorkspace } from "./authoring";
import {
	type ExplorationPort,
	ExplorationSourceError,
	ExplorationSourceNotServedError,
} from "./exploration";
import { projectExplorationManifest } from "./exploration-manifest";

const ORDER: readonly ExplorationSourceKind[] = ["live", "workspace", "local"];

/** Readers per source; an absent entry is a source this host does not serve. */
export type ExplorationReaders = Partial<Record<ExplorationSourceKind, ExplorationPort>>;

/**
 * Publisher admission is the live reader's; file sources never carry it. `unservedHints`
 * names a host's own route to a source it does not serve now (e.g. a flag that connects it).
 */
export function composeExplorationPort(
	readers: ExplorationReaders,
	unservedHints: Partial<Record<ExplorationSourceKind, string>> = {},
): ExplorationPort {
	const served = ORDER.filter((source) => readers[source] !== undefined);
	return {
		served,
		get readsAsPublisher() {
			return readers.live?.readsAsPublisher === true;
		},
		snapshot: (source) => {
			const reader = readers[source];
			if (reader === undefined)
				throw new ExplorationSourceNotServedError(source, served, unservedHints[source]);
			return reader.snapshot(source);
		},
	};
}

/**
 * The scratch workspace as an exploration source. `sourceId` is the opaque root identity
 * (a path digest for a directory, a per-session token for in-memory scratch); `name` and
 * `hint` describe it in an unreadable diagnosis.
 */
export function createWorkspaceExplorationReader(options: {
	workspace: Pick<AuthorWorkspace, "readToml">;
	sourceId: string;
	name: string;
	hint: string;
}): ExplorationPort {
	return {
		async snapshot(source) {
			if (source !== "workspace")
				throw new ExplorationSourceNotServedError(source, ["workspace"]);
			let manifest: Record<string, unknown>;
			try {
				const toml = options.workspace.readToml();
				manifest = toml === null ? {} : (inspectManifest(toml).manifest as Record<string, unknown>);
			} catch (error) {
				const cause = (error instanceof Error ? error.message : String(error)).replace(
					/^loadBundleChainDetailed: /,
					"",
				);
				throw new ExplorationSourceError(`${options.name} is not readable: ${cause}`, options.hint);
			}
			return projectExplorationManifest(manifest, {
				source: "workspace",
				source_id: options.sourceId,
				world: null,
				world_instance: null,
				connection_epoch: "files-v1",
			});
		},
	};
}
