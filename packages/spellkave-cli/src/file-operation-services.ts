// Node effects are separate from operation bodies: retain errno/stat fidelity.
import { lintBundle, patchManifestFile, validateBundle } from "./bundle.ts";
import { inspectDelta } from "./delta-inspect.ts";
import type { ValidationFileServices } from "./file-operations.ts";

export const nodeValidationFileServices: ValidationFileServices = {
	validate: ({ path, deps, bundle }) => validateBundle(path, deps, bundle),
	lint: ({ path, deps, bundle }) => lintBundle(path, deps, bundle),
	patch: ({ path, op, payload, output, noValidate }, signal) => patchManifestFile(path, op, payload, output, noValidate, signal),
	delta: ({ path, roots }, signal) => inspectDelta(path, roots, signal),
};
