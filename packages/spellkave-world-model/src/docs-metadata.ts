/** A page's single verification verdict. */
export type DocsQuality = "tested" | "origin" | "unverified" | "historical" | "planned";

/** Derived from the package owning the build input, never authored in a page. */
export interface DocsProvenance {
	package: string;
	version: string;
	path: string;
}

/** Additive public-help provenance. This object carries no world authority. */
export interface DocsMetadata {
	document_id: string;
	/** Page facts; omitted for collection answers. */
	quality?: DocsQuality;
	quality_evidence?: string[];
	/** Source commit date (SDK) or package build stamp (server); absent if unavailable. */
	updated?: string;
	provenance?: DocsProvenance;
	corpus_revision: string;
	content_status: "implemented" | "planned" | "historical" | "unverified";
	/** Distribution surfaces; this does not certify every described live action. */
	supported_surfaces: string[];
	server_revision: string;
	compatibility: "unknown" | "compatible" | "mismatch";
	feature_prerequisites?: Array<{
		feature: string;
		status: "implemented" | "planned" | "historical";
		minimum_revision: string;
	}>;
	/** Original Markdown href to packaged document/section; never a file read. */
	links?: Array<{ href: string; document_id: string; section?: string }>;
	/** Counts refer to the delivered body, not other sections of the source. */
	links_total?: number;
	links_truncated?: boolean;
	links_hint?: string;
}

/**
 * Who a packaged help page is written for. The author view is the whole corpus;
 * the player view holds only pages tagged `player`. A host fixes the audience
 * from the role it serves; it is never a model-supplied argument.
 */
export const DOCS_AUDIENCES = ["player", "author"] as const;
/** One reader view of the packaged help: `player` or `author`. */
export type DocsAudience = (typeof DOCS_AUDIENCES)[number];
