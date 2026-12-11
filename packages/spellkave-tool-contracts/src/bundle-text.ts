// Descriptions of `bundle` parameters, shared so that one meaning has one text
// on every tool. Every surface (CLI, MCP, Pi) shows the same contract, so each
// sentence must be true on all of them: only the CLI starts with a default write
// bundle today, and the texts promise no other.

/** When a write call may leave `bundle` out. */
export const WRITE_BUNDLE_DEFAULT_TEXT =
	"Required unless the host has a default write bundle, such as the CLI's author.default-bundle.";

/** `bundle` of a write tool whose rows all belong to that bundle. */
export const WRITE_BUNDLE_TEXT = `Bundle owning the rows this call writes. ${WRITE_BUNDLE_DEFAULT_TEXT}`;

/** `bundle` of a read that filters by owning bundle. */
export const BUNDLE_FILTER_TEXT = "Only rows owned by this bundle, e.g. 'aoe_blast'";

/** `bundle` of a read that looks up an authored entity key. */
export const AUTHORED_KEY_BUNDLE_TEXT =
	"Bundle the authored key belongs to, e.g. 'kavemouth'; needed when the key is recorded in more than one bundle.";
