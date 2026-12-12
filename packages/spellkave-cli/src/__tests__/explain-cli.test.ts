import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
// A world author runs `sk explain role dm` (or a capability, an extent kind,
// a binding) to see what the authored content grants and which bundle
// contributed it. The answer must match the `spellkave_explain` tool, an
// unknown id must exit 2 with the nearest ids, and `--source live` must read
// with the caller's ordinary credentials, never the owner's. A fake
// connection stands in for the live world; no node.
import { createAuthorFacingBoundTools } from "@spellkave/author-tools";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ConnectLive, type LiveConnection, runCli } from "../cli";
import { collect } from "./helpers";

afterEach(() => vi.unstubAllEnvs());
describe("sk explain", () => {
	it("shares its structured files answer with the author tool", async () => {
		// World epoch 3: the kernel bootstrap defines no roles, so with no files
		// both surfaces answer the same honest "not found".
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "--no-target", "explain", "role", "dm"], io)).toBe(2);
		const tools = createAuthorFacingBoundTools({
			workspace: { readToml: () => null, writeToml: () => "" },
		}, authorInvocation());
		const answer = await tools
			.find((t) => t.name === "spellkave_explain")!
			.execute("t", { kind: "role", id: "dm" });
		const result = out.map((line) => JSON.parse(line)).find((row) => row.kind === "explain_result");
		const { kind: _kind, rowKind, ...details } = result;
		expect({ ...details, kind: rowKind }).toEqual((answer as { details: unknown }).details);
	});
	it("unknown ids exit 2 with an authored nearest prefix", async () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-explain-"));
		try {
			writeFileSync(
				join(dir, "manifest.toml"),
				`#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"
[[bundles]]
bundle_id = "rules"
display_name = "Rules"
author = "test"
version = "1.0.0"
[[role_definitions]]
role_id = "dm"
bundle_id = "rules"
display_name = "DM"
description = ""
capability_ids = []
`,
			);
			const { io, out } = collect();
			expect(await runCli(["--format", "json", "--target", dir, "explain", "role", "dmm"], io)).toBe(2);
			expect(out.join("\n")).toContain('"nearest_ids":["dm"');
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it("offers no nearest ids when no file authors a role", async () => {
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "--no-target", "explain", "role", "dmm"], io)).toBe(2);
		expect(out.join("\n")).toContain('"nearest_ids":[]');
	});
	it("source live connects once with ordinary credentials and never uses an owner read", async () => {
		vi.stubEnv("SPELLKAVE_URL", "http://127.0.0.1:1");
		vi.stubEnv("SPELLKAVE_DB", "explain-test");
		const close = vi.fn();
		const lookup = vi.fn(() => []);
		const connect: ConnectLive = vi.fn(
			async (): Promise<LiveConnection> => ({
				target: {
					kind: "live",
					lookup,
					resolveRef: () => false,
					applyBatch: async () => {
						throw new Error("read only");
					},
				},
				readsAsPublisher: false,
				connectedIdentity: "ordinary",
				close,
			}),
		);
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "explain", "role", "dm", "--source", "live"], io, connect)).toBe(2);
		expect(connect).toHaveBeenCalledTimes(1);
		expect(close).toHaveBeenCalledTimes(1);
		expect(lookup).toHaveBeenCalledWith("role_definitions");
		expect(out.join("\n")).toContain('"source":"live"');
	});
	it("accepts a targeted binding inspection and preserves its realised presence instead of choosing another row", async () => {
		vi.stubEnv("SPELLKAVE_URL", "http://127.0.0.1:1");
		vi.stubEnv("SPELLKAVE_DB", "explain-test");
		const identity = "a".repeat(64);
		const connect: ConnectLive = vi.fn(
			async (): Promise<LiveConnection> => ({
				target: {
					kind: "live",
					resolveRef: () => false,
					applyBatch: async () => {
						throw new Error("read only");
					},
					lookup: (kind) =>
						kind === "role_definitions"
							? [
									{
										role_id: "dm",
										bundle_id: "core",
										display_name: "DM",
										description: "",
										capability_ids: ["frontier.read_internal"],
									},
								]
							: kind === "role_bindings"
								? [
										{
											binding_id: "house/chosen",
											role_id: "dm",
											subject: identity,
											extent_ref: "east",
											presence_entity_id: "20",
										},
									]
								: [],
				},
				readsAsPublisher: false,
				connectedIdentity: identity,
				explainDisclosure: { connectedIdentity: identity },
				close: () => {},
			}),
		);
		const { io, out } = collect();
		expect(
			await runCli(["--format", "json", "explain", "binding", "house/chosen", "--source", "live"], io, connect),
		).toBe(0);
		expect(
			JSON.parse(out.find((line) => JSON.parse(line).kind === "explain_result")!),
		).toMatchObject({
			rowKind: "binding",
			id: "house/chosen",
			state: "realised",
			definition: { presence_entity_id: "20", extent_ref: "east" },
			identities: [identity],
		});
	});
});

// World API answers come from the pinned bindings package through the tool
// layer; the CLI passes them through unchanged.
describe("sk explain table, view and reducer", () => {
	const tool = (name: string) =>
		createAuthorFacingBoundTools({ workspace: { readToml: () => null, writeToml: () => "" } }, authorInvocation())
			.find((t) => t.name === name)!;
	it.each([
		["table", "entity", 0],
		["view", "place_node", 0],
		["reducer", "r_manipulate", 0],
		["reducer", "manipulate", 2],
	] as const)("sk explain %s %s gives the tool's answer", async (kind, id, exit) => {
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "--no-target", "explain", kind, id], io)).toBe(exit);
		const result = out.map((line) => JSON.parse(line)).find((row) => row.kind === "explain_result");
		const { kind: _kind, rowKind, ...details } = result;
		const answer = await tool("spellkave_explain").execute("t", { kind, id });
		expect({ ...details, kind: rowKind }).toEqual((answer as { details: unknown }).details);
	});
	it("sk query --schema answers several kinds as the tool does", async () => {
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "--no-target", "query", "--schema", "--kind", "entities,actors"], io)).toBe(0);
		const result = out.map((line) => JSON.parse(line)).find((row) => row.kind === "tool_result");
		const answer = await tool("spellkave_query").execute("t", { schema: true, kind: "entities,actors" });
		expect(result.details).toEqual((answer as { details: unknown }).details);
	});
	it("sk query --schema fails when one of several kinds is unknown, as the tool does", async () => {
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "--no-target", "query", "--schema", "--kind", "entities,entitis"], io)).toBe(2);
		const answer = await tool("spellkave_query").execute("t", { schema: true, kind: "entities,entitis" });
		expect((answer as { details: { ok: boolean } }).details.ok).toBe(false);
		expect(out.join("\n")).toContain("entitis");
	});
	it("sk explain reducer --full gives the tool's uncut answer", async () => {
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "--no-target", "explain", "reducer", "r_manipulate", "--full"], io)).toBe(0);
		const result = out.map((line) => JSON.parse(line)).find((row) => row.kind === "explain_result");
		const { kind: _kind, rowKind, ...details } = result;
		const answer = await tool("spellkave_explain").execute("t", { kind: "reducer", id: "r_manipulate", full: true });
		expect({ ...details, kind: rowKind }).toEqual((answer as { details: unknown }).details);
		expect(details).not.toHaveProperty("truncated");
	});
	it("sk explain table --source live opens no connection", async () => {
		const connect = vi.fn<ConnectLive>(async () => {
			throw new Error("must not connect");
		});
		const { io } = collect();
		expect(await runCli(["--format", "json", "explain", "table", "entity", "--source", "live"], io, connect)).toBe(0);
		expect(connect).not.toHaveBeenCalled();
	});
});

function authorInvocation() { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal }; }

describe("sk explain text default and discovery", () => {
	it.each([{ format: [], tty: false }, { format: [], tty: true }, { format: ["--format", "human"], tty: false }])("prints tool text with %j", async ({ format, tty }) => {
		const { io, out } = collect({ stdoutIsTTY: tty });
		expect(await runCli([...format, "--no-target", "explain", "table", "entity"], io)).toBe(0);
		expect(out.join("\n")).toContain("table entity\nsummary:");
		expect(out.join("\n")).not.toContain('"explain_result"');
	});
	it.each(["table", "view", "reducer"].flatMap((kind) => [
		{ kind, args: [kind] },
		{ kind, args: ["--kind", kind] },
		{ kind, args: [`--kind=${kind}`] },
	]))("lists $kind with $args without an id or connection", async ({ kind, args }) => {
		const connect = vi.fn<ConnectLive>(async () => { throw new Error("must not connect"); });
		const { io, out } = collect();
		expect(await runCli(["explain", ...args, "--source", "live"], io, connect)).toBe(0);
		expect(out.join("\n")).toContain(`explain ${kind}`);
		expect(connect).not.toHaveBeenCalled();
	});
	it("narrows names by prefix and keeps JSON opt-in", async () => {
		const { io, out } = collect();
		expect(await runCli(["--format", "json", "--no-target", "explain", "table", "--prefix", "entity"], io)).toBe(0);
		const list = JSON.parse(out[0]!);
		expect(list).toMatchObject({ kind: "explain_result", rowKind: "table", shape: "list", prefix: "entity", ok: true });
		expect(list.entries.length).toBeGreaterThan(0);
		expect(list.entries.every((entry: { id: string }) => entry.id.startsWith("entity"))).toBe(true);
	});
	it("keeps missing non-world ids a usage error", async () => {
		const { io } = collect();
		expect(await runCli(["--no-target", "explain", "role"], io)).toBe(1);
	});
	it.each([["--doc", "entity"], ["--query", "r_manipulate"], ["--doc", "no-such-doc"]])("points docs %j to explain", async (...args) => {
		const { io, out } = collect();
		await runCli(["--no-target", "docs", ...args], io);
		expect(out.join("\n")).toContain("explain");
	});
});
