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

it.each(["ok", "rejected", "usage", "protocol"])("keeps lifecycle notices and available world events on %s", async kind => {
	const notice = { kind: "world_reset" as const, text: "World reset." };
	const response = kind === "protocol" ? { id: 1, ok: false as const, error: { code: "tool_error", message: "Supplied infrastructure failure" }, pushes: [event], notices: [notice] }
		: { ...reply({ ok: kind === "ok", ...(kind === "usage" ? { code: "usage", message: "Bad input" } : {}), consequences: [event] }), notices: [notice] };
	const { code, records } = await invoke(response);
	expect(code).toBe(kind === "ok" ? 0 : kind === "rejected" ? 2 : 1);
	expect(records[0]).toEqual({ kind: "notice", notice, text: notice.text });
	expect(records.at(-1)).toMatchObject({ kind: "push", event });
	if (kind !== "protocol") expect(records.at(-2)).toMatchObject({ kind: "consequence", event });
});

it("rejects malformed daemon results through the CLI adapter without losing notices or pushes", async () => {
	const notice = { kind: "world_reset" as const, text: "World reset." };
	const { code, records } = await invoke({ id: 1, ok: true, result: { content: [{ type: "image", data: "missing mime" }] }, pushes: [event], notices: [notice] });
	expect(code).toBe(1);
	expect(records.map(record => record.kind)).toEqual(["notice", "error", "push"]);
	expect(records[1]).toMatchObject({ scope: "infra", tool: "spellkave_scene", message: expect.stringContaining("malformed tool result") });
});

it("uses exit 2 for the native baseline refusal while preserving its result", async () => {
	const details = { ok: false, code: "baseline_unavailable", message: "Publisher baseline access required" };
	const { code, records } = await invoke(reply(details));
	expect(code).toBe(2); expect(records[0]).toMatchObject({ kind: "tool_result", ok: false, details });
});
