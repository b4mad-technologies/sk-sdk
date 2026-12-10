import { afterEach, expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createSessionOperations, drainSessionEvents, SessionManagementError, type SessionManagementServices, type SessionReply } from "../index.ts";
import { runCli } from "../cli.ts";
import { createRecordIo } from "../output.ts";
import { collect } from "./helpers.ts";

const context = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
const entries = [{ hash: "a", socket: "/run/session-a.sock" }, { hash: "b", socket: "/run/session-b.sock" }];
function services(): SessionManagementServices {
	return { inventory: vi.fn(() => entries), request: vi.fn(async (): Promise<SessionReply> => ({ ok: true, result: { subscribed: true } })) };
}
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>(complete => { resolve = complete; }); return { promise, resolve };
}
afterEach(() => vi.unstubAllEnvs());

it("lists fake inventory and stale entries without acquisition or shutdown", async () => {
	const ports = services(); vi.mocked(ports.request).mockResolvedValueOnce("stale");
	const operations = createSessionOperations(ports);
	expect(await operations.list.run({}, context)).toEqual({ kind: "ok", value: { rows: [
		{ kind: "session", status: "stale", ...entries[0] }, { kind: "session", status: "live", ...entries[1], subscribed: true },
	] } });
	expect(vi.mocked(ports.request).mock.calls.map(call => call[1])).toEqual(["status", "status"]);
	expect(operations.list.world).toBe("none");
});

it("stops selected sockets without inventory; a batch attempts every entry and retains failures", async () => {
	const ports = services(), operations = createSessionOperations(ports);
	await operations.stop.run({ sockets: ["/chosen.sock"] }, context);
	expect(ports.inventory).not.toHaveBeenCalled(); expect(ports.request).toHaveBeenCalledWith("/chosen.sock", "shutdown", context.signal);
	vi.mocked(ports.request).mockClear().mockResolvedValueOnce({ ok: false, error: { code: "bad_request", message: "refused" } }).mockResolvedValueOnce("stale");
	await expect(operations.stop.run({}, context)).rejects.toMatchObject({ reason: "connection", result: { rows: [
		{ kind: "session", status: "error", socket: entries[0]!.socket, error: { code: "bad_request", message: "refused" } },
		{ kind: "session", status: "stale", socket: entries[1]!.socket },
	] } });
	expect(ports.request).toHaveBeenCalledTimes(2);
});

it("retains timeout/protocol errors as failures rather than stale", async () => {
	const ports = services(); vi.mocked(ports.request).mockRejectedValue(new Error("request timed out"));
	await expect(createSessionOperations(ports).stop.run({}, context)).rejects.toBeInstanceOf(SessionManagementError);
	await expect(createSessionOperations(ports).list.run({}, context)).rejects.toMatchObject({ result: { rows: entries.map(entry => ({ kind: "session", status: "error", ...entry, message: "request timed out" })) } });
});

it("aborts a pending request and does not proceed to the next socket", async () => {
	const ports = services(), controller = new AbortController(), entered = deferred<void>();
	vi.mocked(ports.request).mockImplementation((_socket, _op, signal) => new Promise((_resolve, reject) => {
		signal.addEventListener("abort", () => reject(signal.reason), { once: true }); entered.resolve();
	}));
	const result = createSessionOperations(ports).stop.run({}, { ...context, signal: controller.signal });
	await entered.promise; controller.abort(); await expect(result).rejects.toMatchObject({ reason: "aborted" });
	expect(ports.request).toHaveBeenCalledTimes(1);
});

it.each(["human", "jsonl", "toon"] as const)("keeps management records, hints and exit 1 failures in %s", async format => {
	const ports = services(); vi.mocked(ports.request).mockResolvedValueOnce("stale").mockRejectedValueOnce(new Error("timed out"));
	const capture = collect(), expected = collect(), out = createRecordIo(expected.io, format);
	out.record({ kind: "session", status: "stale", socket: entries[0]!.socket });
	out.record({ kind: "session", status: "error", socket: entries[1]!.socket, message: "timed out" });
	out.hint("Next: run sk session list to confirm no player sessions remain.");
	expect(await runCli(["--format", format, "session", "stop", "--all"], capture.io, undefined, undefined, { sessionManagement: ports, host: context.host })).toBe(1);
	expect(capture.out).toEqual(expected.out);
});

it("an empty human list keeps its PLAYER onramp and readonly listing never ensures a daemon", async () => {
	const ports = services(); vi.mocked(ports.inventory).mockReturnValue([]);
	const capture = collect(), ensure = vi.fn();
	expect(await runCli(["--format", "human", "session", "list"], capture.io, undefined, ensure, { sessionManagement: ports, host: context.host })).toBe(0);
	expect(capture.out.join("\n")).toContain("No player sessions are running.");
	expect(capture.out.join("\n")).toContain("sk --profile PLAYER_PROFILE scene");
	expect(ensure).not.toHaveBeenCalled(); expect(ports.request).not.toHaveBeenCalled();
});

it("drains a held grant in order and leaves empty drains silent", async () => {
	const pushes = [{ kind: "first" }, { kind: "second" }], drain = vi.fn(async (): Promise<SessionReply> => ({ ok: true, result: {}, pushes }));
	const held = { ...context, world: { kind: "session" as const, connection: { url: "offline", db: "test", profile: undefined }, client: { drain } } };
	expect(await drainSessionEvents.run({}, held)).toEqual({ kind: "ok", value: { pushes } });
	drain.mockResolvedValue({ ok: true, result: {} });
	expect(await drainSessionEvents.run({}, held)).toEqual({ kind: "ok", value: { pushes: [] } });
});

function eventsEnvironment() {
	vi.stubEnv("SPELLKAVE_URL", "http://world.invalid"); vi.stubEnv("SPELLKAVE_DB", "offline");
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", ""); vi.stubEnv("SPELLKAVE_ACTOR", "hero");
}
it.each(["success", "error", "interrupt", "late-acquisition"] as const)("closes exactly the local events attachment once on %s", async mode => {
	eventsEnvironment();
	const entered = deferred<void>(), ready = deferred<void>(), close = vi.fn(), capture = collect();
	let interrupt!: () => void;
	const unsubscribe = vi.fn(), interrupts = { subscribe(listener: () => void) { interrupt = listener; return unsubscribe; } };
	const drain = vi.fn(async (signal: AbortSignal): Promise<SessionReply> => {
		entered.resolve();
		if (mode === "interrupt") return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
		if (mode === "error") return { ok: false, error: { code: "tool_error", message: "offline failure" } };
		return { ok: true, result: {}, pushes: [] };
	});
	const openSessionEvents = vi.fn(async () => { if (mode === "late-acquisition") { entered.resolve(); await ready.promise; } return { client: { drain }, close }; });
	const before = process.listenerCount("SIGINT");
	const result = runCli(["--format", "jsonl", "events", "--drain"], capture.io, undefined, undefined, { host: context.host, openSessionEvents, invocation: { interrupts } });
	await entered.promise;
	if (mode === "interrupt" || mode === "late-acquisition") interrupt();
	ready.resolve(); expect(await result).toBe(mode === "success" ? 0 : 1);
	expect(close).toHaveBeenCalledOnce(); expect(unsubscribe).toHaveBeenCalledOnce();
	expect(process.listenerCount("SIGINT")).toBe(before);
	if (mode === "success") expect(capture.out).toEqual([]);
	if (mode === "late-acquisition") expect(drain).not.toHaveBeenCalled();
});

it("a pre-aborted drain never acquires an attachment", async () => {
	eventsEnvironment(); const controller = new AbortController(); controller.abort(); const open = vi.fn(), capture = collect();
	expect(await runCli(["events", "--drain"], capture.io, undefined, undefined, { host: context.host, openSessionEvents: open, invocation: { signal: controller.signal } })).toBe(1);
	expect(open).not.toHaveBeenCalled();
});

it.each(["human", "jsonl", "toon"] as const)("renders ordered pushes after disposal in %s", async format => {
	eventsEnvironment();
	const pushes = [
		{ kind: "xp_gained", amount: 50, new_value: 50, observed_at_tick: 22 },
		{ kind: "xp_gained", amount: 25, new_value: 75, observed_at_tick: 23 },
	], capture = collect(), expected = collect(), out = createRecordIo(expected.io, format);
	for (const [index, event] of pushes.entries()) out.record({ kind: "push", event, text: index === 0 ? "🌍 You gain 50 experience — now at 50." : "🌍 You gain 25 experience — now at 75." });
	const close = vi.fn(() => { expect(capture.out).toEqual([]); });
	expect(await runCli(["--format", format, "events", "--drain"], capture.io, undefined, undefined, {
		host: context.host, openSessionEvents: async () => ({ client: { drain: async () => ({ ok: true, result: {}, pushes }) }, close }),
	})).toBe(0);
	expect(capture.out).toEqual(expected.out); expect(close).toHaveBeenCalledOnce();
});
