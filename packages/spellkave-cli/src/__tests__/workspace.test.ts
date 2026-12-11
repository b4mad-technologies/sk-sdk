import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createFileAuthorWorkspace, scratchManifestPath } from "../workspace.ts";

describe("file scratch workspace", () => {
	it("replaces the scratch atomically and keeps the old text when the write fails", () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-workspace-"));
		try {
			const workspace = createFileAuthorWorkspace(dir);
			workspace.writeToml('schema_version = "1.0.0"\n');
			expect(readdirSync(dir)).toEqual(["manifest.toml"]);
			// A directory where the temporary file goes makes the write fail before the rename.
			mkdirSync(`${scratchManifestPath(dir)}.${process.pid}.tmp`);
			expect(() => workspace.writeToml("partial")).toThrow();
			expect(readFileSync(scratchManifestPath(dir), "utf8")).toBe('schema_version = "1.0.0"\n');
			expect(workspace.readToml()).toBe('schema_version = "1.0.0"\n');
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
