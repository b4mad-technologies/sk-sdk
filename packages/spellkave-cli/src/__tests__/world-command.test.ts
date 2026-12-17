import { expect, it, vi } from "vitest";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { WorldResetRefused } from "@spellkave/host/node";
import type { WorldManagementServices } from "@spellkave/host/node";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

function services(): WorldManagementServices {
	return {
		login: () => ({ url: "https://world.example", identity: { credential: { kind: "file", path: "/private/oidc.json" } }, login: { issuer: "https://issuer.example", client_id: "public", audience: "https://world.example" } }),
		names: () => ["garden"], read: () => ({ connection: { url: "https://world.example", db: "garden" }, identity: {}, defaults: {} }),
		write: vi.fn(), inspect: async () => "owner",
		reset: async () => ({ previous_reset_count: "1", reset_count: "2", last_reset_at: "2026-12-15T01:00:00.000Z", reset_count_matches_expected: true }),
	};
}
async function sk(args: string[], source = services()) {
	const io = collect(); const code = await runCli(["--format", "json", "world", ...args], io.io, undefined, undefined, { worldManagement: source });
	return { code, records: io.out.map(line => JSON.parse(line)), io };
}
it("adds/list/resets through the shared operations and JSON conventions", async () => {
	expect(await sk(["add", "garden", "--profile", "home"])).toMatchObject({ code: 0, records: [{ kind: "world_add", profile: "home", url: "https://world.example", db: "garden", role: "owner", world_admin: true }] });
	expect(await sk(["list"])).toMatchObject({ code: 0, records: [{ kind: "world_list", worlds: [{ profile: "garden", role: "owner" }] }] });
	expect(await sk(["reset", "garden", "--confirm", "garden"])).toMatchObject({ code: 0, records: [{ kind: "world_reset", previous_reset_count: "1", reset_count: "2", last_reset_at: "2026-12-15T01:00:00.000Z", reset_count_matches_expected: true }] });
});
it.each(["delete"])("%s is not a verb and names the operator", async verb => {
	expect(await sk([verb, "garden"])).toMatchObject({ code: 1, records: [{ kind: "error", message: "the operator deletes hosted worlds" }] });
});
it("requires exact confirmation before reset and preserves plain admin refusals", async () => {
	const source = services(); source.reset = vi.fn(async () => { throw new WorldResetRefused("not_world_admin", "you do not own this world"); });
	expect((await sk(["reset", "garden", "--confirm", "other"], source)).code).toBe(1); expect(source.reset).not.toHaveBeenCalled();
	expect(await sk(["reset", "garden", "--confirm", "garden"], source)).toMatchObject({ code: 2, records: [{ kind: "operation_result", operation: "world-reset", outcome: { kind: "rejected", code: "not_world_admin", message: "you do not own this world" } }] });
});
it("rejects unknown verbs/flags and missing required arguments", async () => {
	for (const args of [["start"], ["add"], ["add", "garden", "--force"], ["list", "extra"], ["reset", "garden"]]) expect((await sk(args)).code).toBe(1);
});
it("help advertises world operations and does not invoke effects", async () => {
	const io = collect(); const source = services(); source.inspect = vi.fn();
	expect(await runCli(["world", "--help"], io.io, undefined, undefined, { worldManagement: source })).toBe(0);
	expect(io.out.join("\n")).toContain("[--url <url>]");
	expect(io.out.join("\n")).toContain("sk world reset <profile> --confirm <database>"); expect(source.inspect).not.toHaveBeenCalled();
});
it("refuses the old world-node root before importing with a specific upgrade message", async () => {
	const io = collect(); const load = vi.fn();
	const code = await runCli(["--format", "json", "world", "list"], io.io, undefined, undefined, {
		plugins: { entries: [{ package: "@spellkave/world-node", group: "world" }], load,
			packageVersion: name => ({ name, version: "4.2.9", source: null }) },
	});
	expect(code).toBe(1); expect(load).not.toHaveBeenCalled();
	expect(JSON.parse(io.out[0]!).message).toBe("@spellkave/world-node 4.2.9 still uses 'sk world'; upgrade to >= 4.3.0 (local verbs moved to sk node)");
});
it("allows world-node >= 4.3.0 under node alongside the core noun", async () => {
	const { definePlugin, defineGroup, operationVerb } = await import("@spellkave/cli-plugin");
	const { defineOperation } = await import("@spellkave/tool-contracts/operation");
	const { Type } = await import("typebox");
	const plugin = definePlugin({ package: "@spellkave/world-node", root: defineGroup({ name: "node", description: "Local nodes", children: [operationVerb(defineOperation({ name: "status", description: "Status", world: "none", parameters: Type.Object({}), async run() { return { kind: "ok", value: { ready: true } }; } }))] }) });
	const io = collect();
	expect(await runCli(["--format", "json", "world", "list"], io.io, undefined, undefined, {
		worldManagement: services(), plugins: { entries: [{ package: plugin.package, group: "node" }], load: async () => ({ default: plugin }), packageVersion: name => ({ name, version: "4.3.0", source: null }) },
	})).toBe(0);
	expect(JSON.parse(io.out[0]!)).toMatchObject({ kind: "world_list" });
});

it("reports a saved profile as unreachable with exit 0 while preserving cancellation errors", async () => {
	const source = services();
	const saved = new Map<string, unknown>();
	source.write = vi.fn((name, profile) => { saved.set(name, profile); });
	source.inspect = vi.fn(async name => {
		expect(saved.has(name)).toBe(true);
		throw new OperationError("connection", "private transport diagnostic");
	});
	const result = await sk(["add", "garden", "--profile", "home"], source);
	expect(result.code).toBe(0);
	expect(saved.has("home")).toBe(true);
	expect(result.records).toEqual([{ kind: "world_add", profile: "home", url: "https://world.example", db: "garden", reachable: false,
		message: "profile saved; world unreachable: check the database name with the operator" }]);
	source.inspect = vi.fn(async () => { throw new OperationError("aborted", "Operation cancelled."); });
	expect(await sk(["add", "garden"], source)).toMatchObject({ code: 1, records: [{ kind: "error", reason: "aborted" }] });
});

it.each(["https://other.example", "http://127.0.0.1:3000", "http://localhost:3001", "http://[::1]:3002"])("accepts --url through CLI argument parsing: %s", async url => {
	const source = services(); source.read = () => undefined;
	expect(await sk(["add", "garden", "--url", url], source)).toMatchObject({ code: 0, records: [{ kind: "world_add", url, db: "garden" }] });
	expect(source.write).toHaveBeenCalledWith("garden", expect.objectContaining({ connection: { url, db: "garden" }, login: source.login()!.login, identity: source.login()!.identity }));
});
it.each(["http://remote.example", "https://user:secret@world.example", "https://world.example?key=secret", "https://world.example#fragment"])("refuses --url with exit 1 and a safe plain message: %s", async url => {
	const source = services();
	expect(await sk(["add", "garden", "--url", url], source)).toMatchObject({ code: 1, records: [{ kind: "error", reason: "configuration", message: "World URL must use HTTPS or HTTP on 127.0.0.1, localhost or [::1], without credentials, query or fragment." }] });
	expect(source.write).not.toHaveBeenCalled();
});
it("uses the management operation for test only, without owner or endpoint overrides", async () => {
	const source = services();
	source.requestWorld = vi.fn(async () => ({ error: "quota" as const }));
	expect(await sk(["create", "--target", "prod"], source)).toMatchObject({ code: 2, records: [{ outcome: { code: "disabled" } }] });
	for (const tail of [[], ["--target", "other"], ["--target", "test", "--owner", "other"], ["--target", "test", "--url", "https://example.org"]])
		expect((await sk(["create", ...tail], source)).code).toBe(1);
	expect(source.requestWorld).not.toHaveBeenCalled();
	expect(await sk(["create", "--target", "test"], source)).toMatchObject({ code: 2, records: [{ outcome: { code: "quota" } }] });
	expect(source.requestWorld).toHaveBeenCalledOnce();
	source.requestWorld = async () => ({ target: "test", database: "dev-w0123456789abcd-1", identity: "b".repeat(64), requestId: "a".repeat(32), url: "http://127.0.0.1:3000" });
	expect(await sk(["create", "--target", "test"], source)).toMatchObject({ code: 0, records: [{ kind: "world_create", target: "test", database: "dev-w0123456789abcd-1" }] });
});
