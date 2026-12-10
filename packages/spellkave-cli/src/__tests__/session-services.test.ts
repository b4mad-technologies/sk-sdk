import { readdirSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { attachSessionDaemon, sendSessionRequest, SessionDaemonTransportError } from "@spellkave/host/node";
import { createNodeSessionServices, openNodeSessionEvents } from "../session-services.ts";

vi.mock("node:fs", async original => ({ ...await original<object>(), readdirSync: vi.fn() }));
vi.mock("@spellkave/host/node", async original => ({ ...await original<object>(), attachSessionDaemon: vi.fn(), sendSessionRequest: vi.fn() }));
afterEach(() => vi.resetAllMocks());
it("inventory sorts only session socket names and never attaches or sends requests", () => {
	vi.mocked(readdirSync).mockReturnValue(["foreign.sock", "session-b.sock", "unrelated", "session-a.sock"] as never);
	expect(createNodeSessionServices().inventory()).toEqual([
		{ hash: "a", socket: expect.stringMatching(/session-a\.sock$/) }, { hash: "b", socket: expect.stringMatching(/session-b\.sock$/) },
	]);
	expect(attachSessionDaemon).not.toHaveBeenCalled(); expect(sendSessionRequest).not.toHaveBeenCalled();
});
it("only a missing inventory directory is empty", () => {
	vi.mocked(readdirSync).mockImplementation(() => { throw Object.assign(new Error("missing"), { code: "ENOENT" }); });
	expect(createNodeSessionServices().inventory()).toEqual([]);
	vi.mocked(readdirSync).mockImplementation(() => { throw Object.assign(new Error("denied"), { code: "EACCES" }); });
	expect(() => createNodeSessionServices().inventory()).toThrow(expect.objectContaining({ reason: "filesystem" }));
});
it.each(["ENOENT", "ECONNREFUSED", "EACCES", "ENOTSOCK", undefined])("classifies transport %s without masking other failures", async code => {
	const error = new SessionDaemonTransportError("/chosen.sock", "offline", { code }), controller = new AbortController();
	vi.mocked(sendSessionRequest).mockRejectedValue(error);
	const result = createNodeSessionServices().request("/chosen.sock", "shutdown", controller.signal);
	if (code === "ENOENT" || code === "ECONNREFUSED") expect(await result).toBe("stale");
	else await expect(result).rejects.toBe(error);
	expect(sendSessionRequest).toHaveBeenCalledWith("/chosen.sock", { id: 1, op: "shutdown" }, { signal: controller.signal });
});
it("disposal and cancellation affect only the drain attachment, never daemon shutdown", async () => {
	vi.mocked(attachSessionDaemon).mockResolvedValue({ attachment: { socketPath: "/held.sock", spawned: false } } as never);
	vi.mocked(sendSessionRequest).mockResolvedValue({ id: 1, ok: true, result: {}, pushes: [] });
	const controller = new AbortController(), binding = { url: "offline", db: "test", identity: "player", actorId: "hero" };
	const attached = await openNodeSessionEvents(binding, {}, controller.signal);
	await attached.client.drain(controller.signal);
	const signal = vi.mocked(sendSessionRequest).mock.calls[0]![2]!.signal!;
	expect(signal.aborted).toBe(false); attached.close(); expect(signal.aborted).toBe(true);
	expect(vi.mocked(sendSessionRequest).mock.calls.map(call => call[1].op)).toEqual(["drain_pushes"]);
	expect(attachSessionDaemon).toHaveBeenCalledOnce();
});

it("PLAYER attachment disposal cancels local requests without sending shutdown", async () => {
	const { openNodePlayerSession } = await import("../session-services.ts");
	vi.mocked(attachSessionDaemon).mockResolvedValue({ attachment: { socketPath: "/held.sock", spawned: false } } as never);
	vi.mocked(sendSessionRequest).mockResolvedValue({ id: 1, ok: true, result: { content: [] } });
	const controller = new AbortController();
	const attached = await openNodePlayerSession({ url: "offline", db: "test", identity: "player", actorId: "hero" }, {}, controller.signal);
	await attached.invoke("spellkave_scene", {}, controller.signal);
	const signal = vi.mocked(sendSessionRequest).mock.calls[0]![2]!.signal!;
	expect(signal.aborted).toBe(false); attached.close(); expect(signal.aborted).toBe(true);
	expect(vi.mocked(sendSessionRequest).mock.calls.map(call => call[1].op)).toEqual(["invoke"]);
});
