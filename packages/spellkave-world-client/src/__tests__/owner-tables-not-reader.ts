import type { ReaderManifest } from "../reader-manifest";

const rawContainment: ReaderManifest = {
	// @ts-expect-error raw_entity_containment is a private HTTP SQL table, not a reader TableName
	requiredTables: ["raw_entity_containment"],
};

export const ownerTablesNotReader = rawContainment;
