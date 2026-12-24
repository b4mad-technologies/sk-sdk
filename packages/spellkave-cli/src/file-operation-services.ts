// Node effects are separate from operation bodies: retain errno/stat fidelity.
import { inspectBundle, lintBundle, patchManifestFile, renderManifestFile, validateBundle } from "./bundle.ts";
import { exportDelta, inspectDelta } from "./delta-inspect.ts";
import { mapInspect, renderAuthorMap } from "./map.ts";
import type { ValidationFileServices, RenderingFileServices } from "./file-operations.ts";

export const nodeValidationFileServices: ValidationFileServices = {
	validate: ({ path, deps, bundle }) => validateBundle(path, deps, bundle),
	lint: ({ path, deps, bundle }) => lintBundle(path, deps, bundle),
	patch: ({ path, op, payload, output, noValidate }, signal) => patchManifestFile(path, op, payload, output, noValidate, signal),
	delta: ({ path, roots }, signal) => inspectDelta(path, roots, signal),
	deltaExport: ({ path, roots, out }) => exportDelta(path, roots, out),
};


export const nodeRenderingFileServices: RenderingFileServices = {
	render: ({ input, output, noValidate }, signal) => renderManifestFile(input, output, noValidate, signal),
	inspect: ({ path, deps, bundle }) => inspectBundle(path, deps, bundle),
	mapInspect: ({ path, deps, bundle, graphId }) => mapInspect(path, deps, bundle, { graphId }),
	mapRender: ({ path, deps, bundle, output, format, graphId, assetRoot }, signal) => renderAuthorMap(path, deps, bundle, output, format, graphId, assetRoot, signal),
};
