import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createFileAuthorWorkspace, scratchManifestPath } from "../workspace.ts";

describe("file scratch workspace", () => {
	it("replaces the scratch atomically, keeps its mode and keeps the old text when the write fails", () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-workspace-"));
		try {
			const workspace = createFileAuthorWorkspace(dir);
			workspace.writeToml('schema_version = "1.0.0"\n');
			chmodSync(scratchManifestPath(dir), 0o600);
			workspace.writeToml('schema_version = "1.0.0"\n# second\n');
			expect(statSync(scratchManifestPath(dir)).mode & 0o777).toBe(0o600);
			expect(readdirSync(dir)).toEqual(["manifest.toml"]);
			chmodSync(dir, 0o500);
			expect(() => workspace.writeToml("partial")).toThrow();
			chmodSync(dir, 0o700);
			expect(readFileSync(scratchManifestPath(dir), "utf8")).toBe('schema_version = "1.0.0"\n# second\n');
			expect(readdirSync(dir)).toEqual(["manifest.toml"]);
		} finally {
			chmodSync(dir, 0o700);
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
