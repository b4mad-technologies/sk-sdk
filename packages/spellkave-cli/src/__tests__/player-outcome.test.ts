import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachSessionDaemon, type Response } from "@spellkave/host/node";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

vi.mock("@spellkave/host/node", async original => ({
	...(await original<typeof import("@spellkave/host/node")>()), attachSessionDaemon: vi.fn(),
}));
let home: string;
beforeEach(() => {
	vi.clearAllMocks();
	home = mkdtempSync(join(tmpdir(), "sk-player-outcome-"));
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPACETIME_CONFIG_PATH", join(home, "absent.toml"));
	vi.stubEnv("SPELLKAVE_URL", "http://offline.invalid");
	vi.stubEnv("SPELLKAVE_DB", "fixture");
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", `e30.${Buffer.from('{"exp":4102444800}').toString("base64url")}.synthetic`);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

const event = { kind: "dealt_hit", target_name: "Fixture", amount: 1, attacker_id: "hero-1", observed_at_tick: 17 };
function reply(details: unknown): Response {
	return { id: 1, ok: true, result: { content: [{ type: "text", text: "Original response" }], details }, pushes: [event] };
}
function receipt(outcome: string, move: Record<string, unknown> = {}) {
	return { ok: true, receipt: { status: "dispatched", outcome, move }, consequences: [event] };
}
async function invoke(response: Response) {
	const call = vi.fn(async () => response);
	vi.mocked(attachSessionDaemon).mockResolvedValue({ invoke: call } as never);
	const io = collect();
	const code = await runCli(["--format", "jsonl", "--actor", "hero-1", "scene"], io.io);
	expect(call).toHaveBeenCalledOnce();
	return { code, records: io.out.map(line => JSON.parse(line)), io };
}

it.each([
	[receipt("rejected", { status: "rejected", refusal_code: "MOVE-CODE", failure_kind: "predicate_rejected" }), 2],
	[receipt("unobserved", { status: "unobserved_timeout" }), 2],
	[receipt("accepted", { status: "failed", player_message: "Your attempt fails." }), 0],
	[receipt("travelling"), 0],
	[{ status: "rejected", refusal_code: "SERVER-CODE", reason: "Refused" }, 2],
	[{ status: "unknown_handle", reason: "Refresh" }, 2],
	[{ ok: false, code: "opaque_future_code" }, 2],
] as const)("classifies PLAYER details %# without losing results or world events", async (details, expected) => {
	const response = reply(details), before = JSON.stringify(response);
	const { code, records } = await invoke(response);
	expect(code).toBe(expected);
	expect(records[0]).toEqual({ kind: "tool_result", tool: "spellkave_scene", ok: expected === 0, text: "Original response", details });
	expect(records.at(-1)).toMatchObject({ kind: "push", event });
	if ("consequences" in details) expect(records[1]).toMatchObject({ kind: "consequence", event });
	expect(JSON.stringify(response)).toBe(before);
});

it.each(["bad_request", "unknown_tool", "tool_error", "future_error"])("keeps daemon error %s at exit 1", async errorCode => {
	const { code, records } = await invoke({ id: 1, ok: false, error: { code: errorCode, message: "Failure" }, pushes: [event] });
	expect(code).toBe(1);
	expect(records[0]).toEqual({ kind: "error", tool: "spellkave_scene", scope: errorCode === "bad_request" || errorCode === "unknown_tool" ? "usage" : "infra", message: "Failure" });
	expect(records[1]).toMatchObject({ kind: "push", event });
});
