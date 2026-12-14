import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

let taskRoot: string;
beforeEach(() => {
	taskRoot = mkdtempSync(join(tmpdir(), "sk-condition-references-"));
	vi.stubEnv("SPELLKAVE_HOME", join(taskRoot, "sk"));
	vi.stubEnv("XDG_CONFIG_HOME", join(taskRoot, "config"));
	vi.stubEnv("XDG_STATE_HOME", join(taskRoot, "state"));
});
afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(taskRoot, { recursive: true, force: true });
});

it.each([
	{ references: [], id: "stacking_rule", inline: "stacking" },
	{ references: ["--stacking-rule", "own/single"], id: "remove_time_policy", inline: "remove_policy" },
	{ references: ["--remove-time-policy", "own/lifetime"], id: "stacking_rule", inline: "stacking" },
])("explains omitted vocabulary through CLI validation: $id", async ({ references, id, inline }) => {
	const io = collect();
	const code = await runCli([
		"--format", "json", "--workspace", join(taskRoot, "ws"),
		"define_condition", "--bundle", "own", "--id", "held", ...references,
	], io.io);
	expect(code).toBe(1);
	const output = [...io.out, ...io.err].join("\n");
	for (const text of [id, inline, "own bundle", "inline"]) {
		expect(output).toContain(text);
	}
});
