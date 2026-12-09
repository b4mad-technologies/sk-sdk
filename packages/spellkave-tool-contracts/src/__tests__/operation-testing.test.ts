import { expect, it } from "vitest";
import { createMemoryOperationHost } from "../operation-testing.ts";

it("keeps files and virtual time in memory and requires explicit external effects", async () => {
	const host = createMemoryOperationHost({ files: { source: "first", target: "old" }, effects: {
		async http() { return { status: 503, body: "waiting" }; },
	} });
	expect(() => host.writeFile("source", "changed", { exclusive: true })).toThrow("File exists");
	host.rename("source", "target");
	expect(host.readFile("target")).toBe("first"); expect(host.exists("source")).toBe(false);
	expect(host.remove("target")).toBe(true); expect(host.remove("target")).toBe(false);
	const signal = new AbortController().signal;
	await host.sleep(25, signal); expect(host.now()).toBe(25);
	await expect(host.sleep(1, AbortSignal.abort())).rejects.toMatchObject({ reason: "aborted" });
	expect(await host.http("http://fixture", { timeoutMs: 1, signal })).toEqual({ status: 503, body: "waiting" });
	await expect(host.run("unused", [], { signal })).rejects.toMatchObject({ reason: "configuration" });
});
