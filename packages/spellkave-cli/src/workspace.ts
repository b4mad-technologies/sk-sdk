// The CLI implementation of the AuthorWorkspace persistence port.
// Each invocation uses one directory fixed at construction. The caller selects
// a real bundle, so the write guard accepts any bundle id and dependency set
// while rejecting the core profile to avoid poisoning it.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { AuthorWorkspace } from "@spellkave/author-tools";

/** Default scratch location under the caller's cwd. */
export const SK_SCRATCH_DIR = join(".local", "sk-author-scratch");

/**
 * The "never poison core" fence (see this module's header). Throws on
 * violation so a write verb reports an honest rejection rather than a
 * poisoned bundle landing on disk.
 */
export function assertNotCoreProfile(toml: string): void {
	if (/^\s*profile\s*=\s*"core"/m.test(toml)) {
		throw new Error('sk: authored TOML must never set profile = "core".');
	}
}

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
		writeToml(toml: string): string {
			assertNotCoreProfile(toml);
			const path = scratchManifestPath(dir);
			mkdirSync(dirname(path), { recursive: true });
			// Write beside the scratch and rename over it, so a failed write never
			// leaves a truncated manifest behind.
			const temporary = `${path}.${process.pid}.tmp`;
			try {
				writeFileSync(temporary, toml, "utf8");
				renameSync(temporary, path);
			} catch (error) {
				try {
					rmSync(temporary, { force: true });
				} catch {
					// Leave a temporary path we cannot remove; the scratch itself is intact.
				}
				throw error;
			}
			return dir;
		},
	};
}
