import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";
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

it("refuses a locked scratch write with JSON ok:false and CLI exit 1", async () => {
	const dir = mkdtempSync(join(tmpdir(), "sk-workspace-lock-"));
	try {
		const lock = join(dir, "manifest.toml.lock");
		writeFileSync(lock, JSON.stringify({ pid: process.pid, hostname: "another-host", timestamp: Date.now() }));
		const { io, out } = collect();
		const status = await runCli(["--no-target", "--format", "json", "--workspace", dir, "spellkave_write_rows",
			"--bundle", "raceproof", "--kind", "coordinate_kind_definitions", "--rows", JSON.stringify([
				{ coordinate_kind_id: "raceproof/refused", encoding: "GraphLocal", description: "" },
			])], io);
		expect(status).toBe(1);
		expect(out.map(line => JSON.parse(line))).toContainEqual(expect.objectContaining({ ok: false,
			details: expect.objectContaining({ ok: false, code: "workspace_locked" }),
		}));
		expect(out.join("\n")).toContain(`another writer holds the lock '${lock}'`);
		expect(readdirSync(dir)).toEqual(["manifest.toml.lock"]);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}, 15_000);
