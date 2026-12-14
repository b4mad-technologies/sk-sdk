import { afterEach, expect, it, vi } from "vitest";
import type { TSchema } from "typebox";
import { bindTool, type NodeToolCapabilities, type ToolDefinition } from "@spellkave/tool-contracts/runtime";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { authorFacingToolDefinitions, createAuthorFacingBoundTools, type AuthorToolContext, type AuthorToolResult } from "../index.ts";
import { createBrowserAuthorFacingBoundTools } from "../browser.ts";

afterEach(() => vi.restoreAllMocks());
function fixture(signal = new AbortController().signal) {
	const write = vi.fn(() => "scratch");
	const author: AuthorToolContext = { workspace: { readToml: () => null, writeToml: write } };
	const invocation = { host: createMemoryOperationHost(), config: {}, signal };
	return { author, invocation, write };
}
type CanonicalDefinition = ToolDefinition<AuthorToolContext, TSchema, AuthorToolResult<unknown>, NodeToolCapabilities>;
function definition() {
	return authorFacingToolDefinitions.find(tool => tool.name === "spellkave_set_metadata")! as unknown as CanonicalDefinition;
}
function find(tools: ReturnType<typeof createAuthorFacingBoundTools>) {
	return tools.find(tool => tool.name === "spellkave_set_metadata")!;
}
const params = { target: "manifest" as const, key: "editor", value: "test" };

it("retains every canonical descriptor and the original envelope by reference", async () => {
	const h = fixture();
	const tools = createAuthorFacingBoundTools(h.author, h.invocation);
	const original = authorFacingToolDefinitions.map(def => bindTool(def as CanonicalDefinition, { context: h.author, capabilities: {} }));
	const descriptors = <T extends { execute: unknown }>(rows: readonly T[]) => rows.map(({ execute: _execute, ...descriptor }) => descriptor);
	expect(descriptors(tools)).toEqual(descriptors(original));
	const result = { content: [{ type: "text" as const, text: "answer" }, { type: "image" as const, data: "AA==", mimeType: "image/png" }], details: { ok: true }, addedToolNames: ["follow-up"], terminate: true };
	vi.spyOn(definition(), "run").mockResolvedValue(result);
	expect(await find(tools).execute("exact-result", params)).toBe(result);
});

it.each(["rejected", "usage", "malformed_args"])("keeps the complete %s result without altering receipts", async kind => {
	const h = fixture();
	const result = { content: [{ type: "text" as const, text: "original diagnostic" }], details: kind === "usage" ? { ok: false, code: "usage", message: "Original usage diagnostic" } : { ok: false, code: "rejected", receipt: { status: "rejected", outcome: "rejected", host_code: kind === "malformed_args" ? "malformed_args" : "unsupported_action" } }, addedToolNames: ["repair"] };
	vi.spyOn(definition(), "run").mockResolvedValue(result);
	expect(await find(createAuthorFacingBoundTools(h.author, h.invocation)).execute("receipt", params)).toBe(result);
});

it("keeps serialized write call IDs independent and forwards explicit capabilities", async () => {
	const h = fixture();
	const finishes: (() => void)[] = [];
	const run = vi.spyOn(definition(), "run").mockImplementation(async (author, _params, id, caps) => {
		expect(author).toBe(h.author); expect(caps).toEqual(capabilities);
		await new Promise<void>(resolve => finishes.push(resolve));
		return { content: [], details: { id } };
	});
	const capabilities = {};
	const tool = find(createAuthorFacingBoundTools(h.author, h.invocation, capabilities));
	const first = tool.execute("first", params), second = tool.execute("second", params);
	await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
	finishes[0]!();
	expect(await first).toMatchObject({ details: { id: "first" } });
	await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
	finishes[1]!();
	expect(await second).toMatchObject({ details: { id: "second" } });
});

it("checks caller cancellation and schemas before invoking or writing", async () => {
	const h = fixture(AbortSignal.abort());
	const run = vi.spyOn(definition(), "run");
	await expect(find(createAuthorFacingBoundTools(h.author, h.invocation)).execute("cancelled", params)).rejects.toMatchObject({ reason: "aborted" });
	const active = fixture();
	await expect(find(createAuthorFacingBoundTools(active.author, active.invocation)).execute("invalid", { target: "manifest", key: 7 } as never)).rejects.toMatchObject({ name: "ToolArgumentValidationError" });
	expect(run).not.toHaveBeenCalled(); expect(h.write).not.toHaveBeenCalled(); expect(active.write).not.toHaveBeenCalled();
});

it("uses a supplied per-call grant without closing the caller's client", async () => {
	const h = fixture(), close = vi.fn();
	const invocation: OperationContext<"per-call", { close: typeof close }> = { ...h.invocation,
		world: { kind: "per-call", connection: { url: "offline", db: "test", profile: "test" }, client: { close } } };
	const result = { content: [], details: { ok: true } };
	vi.spyOn(definition(), "run").mockResolvedValue(result);
	expect(await find(createAuthorFacingBoundTools(h.author, invocation)).execute("live", params)).toBe(result);
	expect(close).not.toHaveBeenCalled();
});

it("returns the native baseline refusal while unrelated infrastructure errors remain thrown", async () => {
	const h = fixture();
	const failure = Object.assign(new Error("Baseline unavailable"), { code: "baseline_unavailable" });
	const run = vi.spyOn(definition(), "run").mockRejectedValue(failure);
	const tool = find(createAuthorFacingBoundTools(h.author, h.invocation));
	expect(await tool.execute("baseline", params)).toEqual({ content: [{ type: "text", text: failure.message }], details: { ok: false, code: "baseline_unavailable", message: failure.message } });
	const unrelated = new Error("Transport failed"); run.mockRejectedValue(unrelated);
	await expect(tool.execute("transport", params)).rejects.toBe(unrelated);
});

it("requires explicit invocation ports on portable and browser factories", () => {
	const h = fixture();
	if (false) {
		// @ts-expect-error a bound AUTHOR factory no longer invents invocation ports
		createAuthorFacingBoundTools(h.author);
		// @ts-expect-error capabilities cannot stand in for invocation ports
		createAuthorFacingBoundTools(h.author, { node: {} });
		// @ts-expect-error the browser factory requires explicit ports too
		createBrowserAuthorFacingBoundTools(h.author);
		// @ts-expect-error an AUTHOR invocation cannot borrow a session grant
		createAuthorFacingBoundTools(h.author, { ...h.invocation, world: { kind: "session", connection: { url: "offline", db: "test", profile: undefined }, client: {} } });
	}
});
