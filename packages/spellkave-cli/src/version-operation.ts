import { Type } from "typebox";
import { defineOperation } from "@spellkave/tool-contracts/operation";

export interface PackageVersion {
	readonly name: string;
	readonly version: string | null;
	/** Absolute package.json path, or null when the loader has no package metadata. */
	readonly source: string | null;
}
export interface VersionRecord {
	readonly cli: { readonly name: string; readonly version: string | null; readonly commit?: string };
	readonly plugins: readonly PackageVersion[];
}

/** Read installation metadata through the caller's ports; never acquires a world. */
export function createVersionOperation(read: () => VersionRecord) {
	return defineOperation({
		world: "none", name: "version", description: "Read CLI and loaded plugin package versions",
		parameters: Type.Object({}, { additionalProperties: false }),
		async run() { return { kind: "ok", value: read() }; },
	});
}
