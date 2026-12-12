import { afterEach, expect, it, vi } from "vitest";
import { createNodeOperationHost } from "../operation-node.ts";

afterEach(() => vi.unstubAllGlobals());

it.each([
	{ cause: new DOMException("private URL", "TimeoutError"), code: "timeout" },
	{ cause: new TypeError("private URL", { cause: new AggregateError([
		Object.assign(new Error("private address"), { code: "ECONNREFUSED" }),
		Object.assign(new Error("private address"), { code: "ENETUNREACH" }),
	]) }), code: "ECONNREFUSED, ENETUNREACH" },
	{ cause: Object.assign(new Error("private URL"), { code: "secret=query" }), code: "connection error" },
])("reports safe transport diagnostics: $code", async ({ cause, code }) => {
	vi.stubGlobal("fetch", vi.fn().mockRejectedValue(cause));
	await expect(createNodeOperationHost({}, ".").http("https://user:password@example.com/private?token=secret", {
		signal: new AbortController().signal, timeoutMs: 100,
	})).rejects.toMatchObject({ reason: "connection", message: `HTTP GET https://example.com:443 failed (${code}).`, cause });
});

it("keeps cancellation distinct from connection failure and handles malformed URLs safely", async () => {
	const controller = new AbortController(); controller.abort();
	vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("secret", "AbortError")));
	await expect(createNodeOperationHost({}, ".").http("secret", { signal: controller.signal, timeoutMs: 100 }))
		.rejects.toMatchObject({ reason: "aborted", message: "HTTP GET [invalid URL] failed (aborted)." });
});
