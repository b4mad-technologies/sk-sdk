import type { DocsMetadata } from "@spellkave/world-events/docs-metadata";

/** Supplied by an already-authorized host context read, never by docs arguments. */
export interface DocsVersionEvidence {
	server_revision: string;
	compatibility: DocsMetadata["compatibility"];
}

/** Offline lookup never infers a version verdict or performs a context read. */
export function withDocsVersionEvidence(
	metadata: DocsMetadata | undefined,
	evidence?: Readonly<DocsVersionEvidence>,
): DocsMetadata | undefined {
	if (!metadata) return undefined; // Compatible with older adapters omitting metadata.
	const revision = evidence?.server_revision.trim();
	const known = revision && revision !== "unknown" && revision !== "0.0.0";
	return {
		...metadata,
		server_revision: known ? revision : "unknown",
		compatibility: known ? (evidence?.compatibility ?? "unknown") : "unknown",
	};
}
