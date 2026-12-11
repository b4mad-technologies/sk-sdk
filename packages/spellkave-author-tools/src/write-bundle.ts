/**
 * The bundle a write call writes to: the call's own `bundle`, else the default
 * write bundle the host was started with (`AuthorToolContext.defaultBundle`;
 * the CLI sets it from author.default-bundle), else a refusal. Every write tool
 * on every surface resolves it here, so the refusal reads the same everywhere.
 */
import type { AuthorToolContext } from "./authoring.ts";

/** The refusal when neither the call nor the host names a write bundle. */
export const NO_WRITE_BUNDLE_MESSAGE =
	"`bundle` is required: name the bundle that owns the rows this call writes, e.g. 'aoe_blast'; " +
	"this host was started without a default write bundle.";

/** The call's bundle, else the host's default write bundle, else undefined. */
export function writeBundle(
	context: Pick<AuthorToolContext, "defaultBundle">,
	provided: string | undefined,
): string | undefined {
	if (provided !== undefined) return provided;
	return typeof context.defaultBundle === "function" ? context.defaultBundle() : context.defaultBundle;
}

/** Like `writeBundle`, but refuses with `${toolName}: ${NO_WRITE_BUNDLE_MESSAGE}` when there is none. */
export function requireWriteBundle(
	context: Pick<AuthorToolContext, "defaultBundle">,
	provided: string | undefined,
	toolName: string,
): string {
	const bundle = writeBundle(context, provided);
	if (bundle === undefined) throw new Error(`${toolName}: ${NO_WRITE_BUNDLE_MESSAGE}`);
	return bundle;
}
