import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

// Synthetic concurrency observations, not authentication credentials.
const observation = { world_instance_id: "synthetic-world", generation: "5", actor_id: "7", body_entity_id: "107" };
const params = { target_ref: "entity:107", action_id: "synthetic-action", control_token: observation };
let root: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "sk-service-observation-"));
	vi.stubEnv("SPELLKAVE_HOME", root);
	vi.stubEnv("SPACETIME_CONFIG_PATH", join(root, "absent.toml"));
	vi.stubEnv("SPELLKAVE_URL", "http://offline.invalid");
	vi.stubEnv("SPELLKAVE_DB", "fixture");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

it.each(["flags", "json"])("forwards the declared Service observation unchanged through %s", async mode => {
	const invoke = vi.fn(async (_tool: string, _args: unknown) => ({ id: 1, ok: true as const, result: { content: [], details: { ok: true } } }));
	const close = vi.fn();
	const args = mode === "json" ? ["--json", JSON.stringify(params)] : ["--target-ref", params.target_ref, "--action-id", params.action_id, "--control-token", JSON.stringify(observation)];
	const output = collect();
	const code = await runCli(["--format", "json", "--actor", "7", "manipulate", ...args], output.io, undefined, undefined, {
		openPlayerSession: async binding => {
			expect(binding.actorId).toBe("7");
			return { invoke: invoke as never, close };
		},
	});
	expect(code).toBe(0);
	expect(invoke.mock.calls[0]?.slice(0, 2)).toEqual(["spellkave_manipulate", params]);
	expect(close).toHaveBeenCalledOnce();
});

it("rejects undeclared concurrency fields before opening a session", async () => {
	const openPlayerSession = vi.fn();
	const output = collect();
	const code = await runCli(["--format", "json", "--actor", "7", "manipulate", "--json", JSON.stringify({ ...params, control_token: { ...observation, unexpected: true } })], output.io, undefined, undefined, { openPlayerSession });
	expect(code).toBe(1);
	expect(openPlayerSession).not.toHaveBeenCalled();
	expect(output.out.join("\n")).toContain("/control_token/unexpected");
});
