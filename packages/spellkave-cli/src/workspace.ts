// The CLI implementation of the AuthorWorkspace persistence port.
// Each invocation uses one directory fixed at construction. The caller selects
// a real bundle, so the write guard accepts any bundle id and dependency set
// without reserving any content profile.

import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import type { AuthorWorkspace } from "@spellkave/author-tools";
import { writeFileAtomically } from "@spellkave/author-tools/node";

/** Default scratch location under the caller's cwd. */
export const SK_SCRATCH_DIR = join(".local", "sk-author-scratch");

/** @deprecated Profiles have no special meaning; retained for API compatibility. */
export function assertNotCoreProfile(_toml: string): void {}

/** Absolute path to the scratch `manifest.toml` under `dir`, whether or not it exists yet. */
export function scratchManifestPath(dir: string): string {
	return join(dir, "manifest.toml");
}

/**
 * Build the `AuthorWorkspace` bound into this invocation's
 * `AuthorToolContext`. `dir` is the scratch bundle's own directory — the
 * accumulating manifest every write verb reads back and rewrites.
 */
export function createFileAuthorWorkspace(dir: string): AuthorWorkspace {
	return {
		readToml(): string | null {
			try {
				return readFileSync(scratchManifestPath(dir), "utf8");
			} catch {
				return null;
			}
		},
		filePath: () => resolve(scratchManifestPath(dir)),
		writeToml(toml: string): string {
			const path = scratchManifestPath(dir);
			mkdirSync(dirname(path), { recursive: true });
			// Never leaves a truncated scratch: see writeFileAtomically.
			writeFileAtomically(path, toml);
			return dir;
		},
	};
}
