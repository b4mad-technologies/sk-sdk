import { render_manifest_include, split_manifest_fragment } from "@spellkave/validate-wasm";
import {
	type RenderManifestIncludeOptions,
	renderManifestIncludeWith,
	splitIncludedManifestMetadataWith,
} from "./included-manifest-metadata-core";

export type {
	IncludedManifestMetadata,
	RenderManifestIncludeOptions,
} from "./included-manifest-metadata-core";

/**
 * Renders standalone manifest TOML as an include fragment with root-owned fields removed.
 * Pass retainMetadata to keep its authored metadata.
 */
export function renderManifestInclude(
	rendered: string,
	options: RenderManifestIncludeOptions = {},
): string {
	return renderManifestIncludeWith(render_manifest_include, rendered, options);
}
/**
 * Returns an include's local metadata and row TOML as separate values. Throws when the
 * Rust formatter cannot parse the fragment.
 */
export function splitIncludedManifestMetadata(fragmentToml: string) {
	return splitIncludedManifestMetadataWith(split_manifest_fragment, fragmentToml);
}
