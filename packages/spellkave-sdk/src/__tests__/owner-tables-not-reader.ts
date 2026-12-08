import type { ReaderManifest } from "../reader-manifest";

const rawContainment: ReaderManifest = {
	// @ts-expect-error raw_entity_containment is an owner-subscription table, not a reader TableName
	requiredTables: ["raw_entity_containment"],
};

export const ownerTablesNotReader = rawContainment;
