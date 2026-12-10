import { EventEmitter, getEventListeners } from "node:events";
import * as net from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { sendSessionRequest } from "../../node/client.ts";

vi.mock("node:net", async original => ({ ...await original<object>(), createConnection: vi.fn() }));
class FakeSocket extends EventEmitter {
	setEncoding = vi.fn(); write = vi.fn(); destroy = vi.fn();
}
function socket() {
	const socket = new FakeSocket(); vi.mocked(net.createConnection).mockReturnValue(socket as unknown as net.Socket); return socket;
}
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });
it("pre-aborted requests create no socket", async () => {
	const controller = new AbortController(); controller.abort();
	await expect(sendSessionRequest("unused", { id: 1, op: "status" }, { signal: controller.signal })).rejects.toBe(controller.signal.reason);
	expect(net.createConnection).not.toHaveBeenCalled();
});
it.each(["success", "error", "cancel", "timeout", "protocol"])("releases just its socket and abort listener once on %s", async mode => {
	vi.useFakeTimers(); const fake = socket(), controller = new AbortController();
	const before = getEventListeners(controller.signal, "abort").length;
	const result = sendSessionRequest("unused", { id: 1, op: "status" }, { signal: controller.signal });
	const settled = result.then(value => value, error => error);
	fake.emit("connect");
	if (mode === "success") fake.emit("data", '{"id":1,"ok":true,"result":{}}\n');
	if (mode === "protocol") fake.emit("data", '{"id":2,"ok":true,"result":{}}\n');
	if (mode === "error") fake.emit("error", new Error("offline socket failure"));
	if (mode === "timeout") vi.advanceTimersByTime(15_000);
	if (mode === "cancel") controller.abort();
	const response = await settled;
	if (mode === "success") expect(response).toEqual({ id: 1, ok: true, result: {} });
	else expect(response).toBeInstanceOf(Error);
	expect(fake.destroy).toHaveBeenCalledOnce(); expect(fake.eventNames()).toEqual([]);
	expect(getEventListeners(controller.signal, "abort")).toHaveLength(before);
	expect(vi.getTimerCount()).toBe(0); controller.abort(); expect(fake.destroy).toHaveBeenCalledOnce();
	expect(fake.write).toHaveBeenCalledWith('{"id":1,"op":"status"}\n');
});
