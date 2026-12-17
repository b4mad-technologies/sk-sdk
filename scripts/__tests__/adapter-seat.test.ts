// Real seat ports and operations over contract-derived rows. Only transport is fake.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connect as defaultConnect } from "../../packages/spellkave-world-client/src/index.ts";
import type { connect, SpellkaveSession } from "../../packages/spellkave-world-client/src/index.ts";
import { snapshotDbFromRows, refusalError, type FixtureRow } from "../../packages/spellkave-world-client/src/testing.ts";
import { createActorlessSeatPorts, createSeatOperationClient, createWorldBindingRegistry, openWorldBinding, seatOperations } from "../../packages/spellkave-host/src/index.ts";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { seatCommand } from "../../packages/spellkave-cli/src/seat-command.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";
import { collect } from "../../packages/spellkave-cli/src/__tests__/helpers.ts";
import { claimSeatAsCaller, isOfferedFreeSeatInWorld } from "../../packages/spellkave-player-mcp/src/identity/seat-claim.ts";
import { probeWorldSeat } from "../../packages/spellkave-player-mcp/src/identity/world-router.ts";

vi.mock("../../packages/spellkave-world-client/src/index.ts", async original => ({
	...await original<typeof import("../../packages/spellkave-world-client/src/index.ts")>(), connect: vi.fn(),
}));
const target = { url: "https://world.example", db: "garden", profile: undefined };
const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.fixture`;
function fixture(options: { occupied?: boolean; missing?: "seat" | "actor" | "actor_identity"; disconnected?: boolean; lostAck?: boolean; connectionScoped?: boolean } = {}) {
	const bindings: FixtureRow<"actor_identity">[] = [];
	const seats: FixtureRow<"seat">[] = [{ actorId: 7n, entityId: 107n, name: "Cell", claimed: !!options.occupied, embodied: true }];
	const db = snapshotDbFromRows({ actor: [{ actorId: 7n, currentBody: 107n }], actor_identity: bindings,
		seat: seats, world_time: [{ tick: 3n }], capability: [], entity_tag: [],
		entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [], manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }] });
	if (options.missing) delete db[options.missing];
	const claim = vi.fn(async () => {
		if (options.occupied) throw refusalError("SEAT-ERROR-001", { details: { reason: "already_claimed" } });
		bindings.push({ actorId: 7n, role: "primary", boundAtTick: 3n }); seats[0]!.claimed = true;
		if (options.lostAck) throw new Error("private transport detail");
	});
	const disconnect = vi.fn(() => { if (options.connectionScoped) { bindings.splice(0); seats[0]!.claimed = false; } });
	const connectFn = vi.fn<typeof connect>(async () => {
		if (options.disconnected) throw new Error("private transport detail");
		return { ready: Promise.resolve(), authenticatedIdentity: { toHexString: () => "a".repeat(64) },
			conn: { db, reducers: { rClaimActor: claim } }, disconnect, replaceReaderManifests: async () => {},
		} as unknown as SpellkaveSession;
	});
	const registry = createWorldBindingRegistry({ open: (world, deps) => openWorldBinding(world, { ...deps, connectFn }) });
	const ports = createActorlessSeatPorts(registry);
	const client = createSeatOperationClient(ports, target, { token });
	const context = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "per-call" as const, connection: target, client } };
	const close = vi.fn();
	async function cli(argv: string[]) {
		vi.stubEnv("SPELLKAVE_URL", target.url); vi.stubEnv("SPELLKAVE_DB", target.db);
		const io = collect();
		const code = await runCli(["--format", "json", "seat", ...argv], io.io, undefined, undefined,
			{ openSeat: () => ({ client, close }) });
		return { code, records: io.out.map(line => JSON.parse(line)) };
	}
	return { ports, client, context, claim, close, disconnect, connectFn, cli, registry };
}
let seatHome: string;
beforeEach(() => {
	seatHome = mkdtempSync(join(tmpdir(), "sk-seat-contract-"));
	vi.stubEnv("SPELLKAVE_HOME", seatHome);
	vi.stubEnv("SPACETIME_CONFIG_PATH", join(seatHome, "missing-spacetime.toml"));
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", token);
	vi.stubEnv("SPELLKAVE_ACTOR", "");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(seatHome, { recursive: true, force: true }); });

describe.each(["package", "CLI", "MCP"] as const)("seat contract parity: %s", adapter => {
	it("lists a public offer, claims only as self, then reads a distinct controlled body", async () => {
		const f = fixture();
		try {
			if (adapter === "package") {
				expect(await seatOperations.list.run({}, f.context)).toMatchObject({ kind: "ok", value: { seats: [{ actor_id: "7", entity_id: "107", claimed: false }], held_seats: [] } });
				expect(await seatOperations.claim.run({ actor_id: "7" }, f.context)).toEqual({ kind: "ok", value: { actor_id: "7", role: "primary" } });
				expect(await seatOperations.held.run({}, f.context)).toMatchObject({ kind: "ok", value: { held_seats: [{ seatActorId: "7", bodyId: "107" }] } });
			} else if (adapter === "CLI") {
				expect(await f.cli(["list"])).toMatchObject({ code: 0, records: [{ outcome: { value: { seats: [{ actor_id: "7", entity_id: "107", claimed: false }], held_seats: [] } } }] });
				expect((await f.cli(["claim", "7"])).code).toBe(0);
				expect(await f.cli(["held"])).toMatchObject({ code: 0, records: [{ outcome: { value: { held_seats: [{ seatActorId: "7", bodyId: "107" }] } } }] });
				expect(f.close).toHaveBeenCalledTimes(3);
			} else {
				expect(await isOfferedFreeSeatInWorld(f.ports, target.url, target.db, token, "7")).toBe(true);
				await claimSeatAsCaller(f.ports, target.url, target.db, token, "7");
				expect(await probeWorldSeat(f.ports, target.url, target.db, token, "7")).toMatchObject({ actorId: "107", role: "primary" });
			}
			expect(f.claim).toHaveBeenCalledExactlyOnceWith({ actorId: 7n, role: "primary" });
			expect(f.connectFn.mock.calls[0]![0]).toMatchObject({ token, connectedActorId: "" });
			expect(JSON.stringify((await seatOperations.list.run({}, f.context)))).not.toContain(token);
		} finally { f.registry.close(); }
		expect(f.disconnect).toHaveBeenCalledOnce();
	});
	it("preserves an occupied-seat refusal without claiming a body or retrying", async () => {
		const f = fixture({ occupied: true });
		try {
			if (adapter === "package") expect(await seatOperations.claim.run({ actor_id: "7" }, f.context)).toMatchObject({ kind: "rejected", code: "seat_claim_refused", refusal_code: "SEAT-ERROR-001" });
			else if (adapter === "CLI") expect(await f.cli(["claim", "7"])).toMatchObject({ code: 2, records: [{ outcome: { kind: "rejected", refusal_code: "SEAT-ERROR-001" } }] });
			else await expect(claimSeatAsCaller(f.ports, target.url, target.db, token, "7")).rejects.toMatchObject({ refusalCode: "SEAT-ERROR-001" });
			expect((await f.ports.snapshot(target, { token })).heldSeats).toEqual([]);
			expect(f.claim).toHaveBeenCalledOnce();
		} finally { f.registry.close(); }
	});
	it.each(["seat", "actor", "actor_identity", "transport"] as const)("fails when %s is unavailable instead of reporting an empty catalog", async missing => {
		const f = fixture(missing === "transport" ? { disconnected: true } : { missing });
		try {
			if (adapter === "package") await expect(seatOperations.list.run({}, f.context)).rejects.toMatchObject({ reason: "connection" });
			else if (adapter === "CLI") expect(await f.cli(["list"])).toMatchObject({ code: 1, records: [{ kind: "error", scope: "infra", reason: "connection" }] });
			else await expect(isOfferedFreeSeatInWorld(f.ports, target.url, target.db, token, "7")).rejects.toMatchObject({ reason: "connection" });
			if (adapter === "package") await expect(seatOperations.claim.run({ actor_id: "7" }, f.context)).rejects.toMatchObject({ reason: "connection" });
			else if (adapter === "CLI") expect((await f.cli(["claim", "7"])).code).toBe(1);
			else await expect(claimSeatAsCaller(f.ports, target.url, target.db, token, "7")).rejects.toMatchObject({ reason: "connection" });
			expect(f.claim).not.toHaveBeenCalled();
		} finally { f.registry.close(); }
	});
});

it("validates IDs and refuses authority parameters before dispatch", async () => {
	const f = fixture();
	try {
		for (const argv of [["claim", "0"], ["claim", "18446744073709551616"], ["claim", "7", "--role", "dm"], ["claim", "7", "--identity", "other"], ["list", "extra"]]) {
			expect((await f.cli(argv)).code).toBe(1);
		}
		expect(f.claim).not.toHaveBeenCalled();
		await expect(seatOperations.claim.run({ actor_id: "7", role: "dm" } as never, f.context)).rejects.toThrow();
	} finally { f.registry.close(); }
});
it("never retries after lost acknowledgement; a separate held read establishes the outcome", async () => {
	const f = fixture({ lostAck: true });
	try {
		expect(await f.cli(["claim", "7"])).toMatchObject({ code: 1, records: [{ reason: "connection" }] });
		expect(await f.cli(["held"])).toMatchObject({ code: 0, records: [{ outcome: { value: { held_seats: [{ seatActorId: "7", bodyId: "107" }] } } }] });
		expect(f.claim).toHaveBeenCalledOnce();
	} finally { f.registry.close(); }
});
it("advertises pre-actor commands without connecting and dispatches the root seat noun", async () => {
	const f = fixture();
	const openSeat = vi.fn(() => ({ client: f.client, close: f.close }));
	vi.stubEnv("SPELLKAVE_URL", target.url); vi.stubEnv("SPELLKAVE_DB", target.db);
	try {
		const help = collect();
		expect(await runCli(["seat", "--help"], help.io, undefined, undefined, { openSeat })).toBe(0);
		expect(help.out.join("\n")).toContain("sk seat claim <actor-id>");
		expect(openSeat).not.toHaveBeenCalled();
		const io = collect();
		expect(await runCli(["--format", "json", "seat", "list"], io.io, undefined, undefined, { openSeat })).toBe(0);
		expect(JSON.parse(io.out[0]!)).toMatchObject({ operation: "seat-list", outcome: { value: { seats: [{ actor_id: "7", entity_id: "107" }] } } });
	} finally { f.registry.close(); }
});

it("runs the production CLI connector on the explicit caller channel and closes every invocation", async () => {
	const f = fixture();
	vi.mocked(defaultConnect).mockImplementation(f.connectFn);
	vi.stubEnv("SPELLKAVE_URL", target.url); vi.stubEnv("SPELLKAVE_DB", target.db);
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", token); vi.stubEnv("SPELLKAVE_ACTOR", "");
	try {
		for (const argv of [["claim", "7"], ["held"]]) {
			const io = collect();
			expect(await runCli(["--format", "json", "seat", ...argv], io.io)).toBe(0);
			if (argv[0] === "held") expect(JSON.parse(io.out[0]!)).toMatchObject({ outcome: { value: { held_seats: [{ seatActorId: "7", bodyId: "107" }] } } });
		}
		expect(f.claim).toHaveBeenCalledExactlyOnceWith({ actorId: 7n, role: "primary" });
		expect(f.disconnect).toHaveBeenCalledTimes(2);
		for (const [args] of f.connectFn.mock.calls) expect(args).toMatchObject({ token, connectedActorId: "" });
	} finally { f.registry.close(); vi.mocked(defaultConnect).mockReset(); }
});
it("does not acquire or dispatch a cancelled seat operation", async () => {
	const f = fixture(), controller = new AbortController(); controller.abort();
	try {
		await expect(seatOperations.claim.run({ actor_id: "7" }, { ...f.context, signal: controller.signal })).rejects.toMatchObject({ reason: "aborted" });
		expect(f.connectFn).not.toHaveBeenCalled(); expect(f.claim).not.toHaveBeenCalled();
	} finally { f.registry.close(); }
});

it("registers every seat operation once in the native command tree with the claim positional", () => {
	const group = seatCommand.create({ openSeat: () => { throw new Error("Help must not acquire"); } });
	expect(group.name).toBe("seat");
	expect(group.children.map(node => node.name)).toEqual(["list", "claim", "held"]);
	for (const node of group.children) {
		expect(node.kind).toBe("verb");
		if (node.kind !== "verb") throw new Error("Expected a native operation verb");
		expect(node.operation).toBe(seatOperations[node.name as keyof typeof seatOperations]);
		expect(node.operation.world).toBe("per-call");
		expect(node.positionals ?? []).toEqual(node.name === "claim" ? ["actor_id"] : []);
	}
});

it("does not imply durability when a connection-scoped claim ends at command disconnect", async () => {
	const f = fixture({ connectionScoped: true });
	vi.mocked(defaultConnect).mockImplementation(f.connectFn);
	vi.stubEnv("SPELLKAVE_URL", target.url); vi.stubEnv("SPELLKAVE_DB", target.db);
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", token); vi.stubEnv("SPELLKAVE_ACTOR", "");
	try {
		const acknowledged = collect();
		expect(await runCli(["--format", "json", "seat", "claim", "7"], acknowledged.io)).toBe(0);
		expect(JSON.parse(acknowledged.out[0]!)).toMatchObject({ outcome: { value: { actor_id: "7", role: "primary" } } });
		const readback = collect();
		expect(await runCli(["--format", "json", "seat", "held"], readback.io)).toBe(0);
		expect(JSON.parse(readback.out[0]!)).toMatchObject({ outcome: { value: { held_seats: [] } } });
		expect(f.claim).toHaveBeenCalledOnce(); expect(f.disconnect).toHaveBeenCalledTimes(2);
	} finally { f.registry.close(); vi.mocked(defaultConnect).mockReset(); }
});
