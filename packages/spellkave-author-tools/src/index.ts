/** Browser-safe canonical AUTHOR execution and orchestration. */

export * from "./applyset-definition-tables.ts";
export * from "./applyset-world-rows.ts";
export * from "./author-target.ts";
export * from "./authoring.ts";
export type { CallStyle } from "./call-style.ts";
export {
	authoringCollectionMetadata,
	authoringCorpusRevision,
	authoringDocMetadata,
	getAuthoringDoc,
	getAuthoringExample,
	isIndexedAuthoringDoc,
	listAuthoringDocs,
	listAuthoringExamples,
	PLAYER_DOCS_COLLECTION_ID,
	queryAuthoringDocs,
	queryAuthoringExamples,
} from "./docs-corpus.ts";
export { createAuthorFacingOperations } from "./operations.ts";
export * from "./authoring-verbs.ts";
export type { CanIPort, CanIProbeAnswer, CanITarget } from "./can-i-tools";
export { EXPLAIN_VOCABULARY_TABLES } from "./explain-tools";
export * from "./exploration";
export * from "./exploration-manifest";
export * from "./exploration-sources";
export * from "./grant-tools";
export {
	entityMentionFields,
	entityReferenceFields,
	newFatalDiagnostics,
	planEntityRemoval,
	removeEntityFromScratch,
} from "./remove-entity.ts";
export * from "./write-bundle.ts";

export * from "./hand-over-tools";

export * from "./scene-render";
export * from "./scene-tools";
export * from "./visible-rows";
