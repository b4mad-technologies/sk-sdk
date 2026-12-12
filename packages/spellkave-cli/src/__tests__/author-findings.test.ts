// `sk note_doc_gap` / `sk declare_inexpressible` offline: the finding lands in the
// local findings log under the Spellkave state directory, through the same host
// port as the daemon and Pi, and the tool answer says so. Temp state only; no world.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AUTHOR_FINDINGS_WHERE, readAuthorFindings } from "@spellkave/host/node";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { EXIT_OK, runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "sk-cli-findings-"));
	vi.stubEnv("SPELLKAVE_HOME", join(home, "sk"));
	vi.stubEnv("XDG_CONFIG_HOME", join(home, "config"));
	vi.stubEnv("XDG_STATE_HOME", join(home, "state"));
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	rmSync(home, { recursive: true, force: true });
});

it("records a doc gap in the local findings log and answers where, without a network call", async () => {
	const fetch = vi.spyOn(globalThis, "fetch");
	const io = collect();
	const code = await runCli(
		["--format", "json", "--workspace", join(home, "ws"), "note_doc_gap", "--doc", "dsl-grammar", "--expected", "a decay verb", "--actual", "MF-VAL-001"],
		io.io,
	);
	expect(code).toBe(EXIT_OK);
	const lines = io.out.map((line) => JSON.parse(line) as Record<string, unknown>);
	expect(lines.find((line) => line.kind === "tool_result")).toMatchObject({
		ok: true,
		details: { doc: "dsl-grammar", recorded: true, where: AUTHOR_FINDINGS_WHERE },
	});
	// The CLI keeps printing the finding on its JSONL stream too.
	expect(lines.find((line) => line.kind === "finding")).toMatchObject({ finding: { kind: "doc_gap", doc: "dsl-grammar" } });
	const read = readAuthorFindings();
	expect(read.gap_reports).toBe(1);
	expect(read.findings[0]?.data).toMatchObject({ surface: "cli", tool: "spellkave_note_doc_gap", actual: "MF-VAL-001" });
	expect(fetch).not.toHaveBeenCalled();
});
