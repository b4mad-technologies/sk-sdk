import { refusalError } from "@spellkave/world-client/testing";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { bindTool } from "@spellkave/tool-contracts/runtime";
import { describe, expect, it, vi } from "vitest";
import {
	createPaceTimeTools,
	createPaceTimeOperations,
	hasPaceTimeAuthority,
	type PaceTimePort,
	paceTimeToolDefinition,
	paceTimeToolDefinitions,
} from "../pace-time";

function port(publisher = false) {
	const identity = (value: string) => ({ toHexString: () => value });
	const events: { id: bigint; tick: bigint; requestId: string }[] = [];
	const iter = <T>(rows: T[]) => ({ iter: () => rows });
	const capabilities = [{ entityId: 9n, capabilityId: "frontier.pace_time", grantedAtTick: 0n }];
	const paceTime = vi.fn(async (args: { requestId: string }) => {
		events.push({ id: 77n, tick: 4n, requestId: args.requestId });
		events.push({ id: 78n, tick: 4n, requestId: "other concurrent caller" });
	});
	const connection = {
		identity: identity(publisher ? "publisher" : "caller"),
		db: {
			config: iter([{ operatorIdentity: identity("publisher"), tickIntervalSecs: 300n }]),
			actorIdentity: iter([{ actorId: 2n, identity: identity("caller") }]),
			actor: iter([{ actorId: 2n, currentBody: 9n }]),
			roleBinding: iter([{ presenceEntityId: 9n, realisedAtTick: 0n }]),
			capability: iter(capabilities),
			worldTime: iter([{ tick: 4n }]),
			worldEvent: iter(events),
			worldTickTimer: iter([]),
		},
		reducers: { paceTime },
	};
	return { port: { connection } as unknown as PaceTimePort, paceTime, capabilities };
}

describe("capability-owned time factory", () => {
	it("does not expose time with an absent world connection", () =>
		expect(createPaceTimeTools(sessionInvocation(undefined))).toEqual([]));
	it("refuses the publisher before any RPC even if manually bound", async () => {
		const p = port(true);
		expect(createPaceTimeTools(sessionInvocation(p.port))).toEqual([]);
		const tool = bindTool(paceTimeToolDefinition, { context: p.port, capabilities: {} });
		await expect(tool.execute("publisher", { op: "pause" })).rejects.toThrow(
			"publisher connection",
		);
		expect(p.paceTime).not.toHaveBeenCalled();
	});
	it("discovers by live capability without a role-name check", () => {
		const p = port();
		expect(createPaceTimeTools(sessionInvocation(p.port)).map((t) => t.name)).toEqual(["spellkave_pace_time"]);
		expect(createPaceTimeTools(sessionInvocation(p.port)).map((t) => t.name)).toEqual(
			paceTimeToolDefinitions.map((definition) => definition.name),
		);
		p.capabilities.splice(0);
		expect(hasPaceTimeAuthority(p.port)).toBe(false);
		expect(createPaceTimeTools(sessionInvocation(p.port))).toEqual([]);
	});
	it("a cached tool refuses after revocation", async () => {
		const p = port();
		const tool = createPaceTimeTools(sessionInvocation(p.port))[0];
		if (!tool) throw new Error("expected caller-owned pacing tool");
		p.capabilities.splice(0);
		await expect(tool.execute("revoked", { op: "resume" })).rejects.toThrow(
			"frontier.pace_time unavailable",
		);
		expect(p.paceTime).not.toHaveBeenCalled();
	});
	it("returns a structured refusal and preserves transport failures", async () => {
		const p = port();
		const tool = createPaceTimeTools(sessionInvocation(p.port))[0]!;
		p.paceTime.mockRejectedValueOnce(refusalError("PACE-DUPLICATE-001"));
		await expect(tool.execute("refused", { op: "pause" })).resolves.toMatchObject({ details: { status: "rejected", refusal_code: "PACE-DUPLICATE-001", retryable: false } });
		const transport = new Error("disconnected");
		p.paceTime.mockRejectedValueOnce(transport);
		await expect(tool.execute("transport", { op: "pause" })).rejects.toBe(transport);
	});

	it("returns its correlated id rather than a concurrent caller's newer header", async () => {
		const p = port();
		const tool = createPaceTimeTools(sessionInvocation(p.port))[0];
		if (!tool) throw new Error("expected caller-owned pacing tool");
		const result = await tool.execute("pause", { op: "pause" });
		if (!("event_id" in result.details)) throw new Error("expected pacing receipt");
		expect(result.details.event_id).toBe("77");
		expect(result.details.paused).toBe(true);
		expect(p.paceTime.mock.calls[0]?.[0].requestId).toMatch(/^[0-9a-f]{32}$/);
	});
});


it("exposes pacing as an authority-selected session operation and rechecks revocation", async () => {
	const p = port(), options = { toolCallId: () => "native-pacing" };
	expect(createPaceTimeOperations(undefined, options)).toEqual([]);
	expect(createPaceTimeOperations(port(true).port, options)).toEqual([]);
	const operations = createPaceTimeOperations(p.port, options);
	expect(operations.map(operation => operation.name)).toEqual(paceTimeToolDefinitions.map(definition => definition.name));
	const operation = operations[0]!;
	const context = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client: p.port } };
	expect(await operation.run({ op: "pause" }, context)).toMatchObject({ kind: "ok", value: { details: { event_id: "77" } } });
	p.paceTime.mockRejectedValueOnce(refusalError("PACE-CODE"));
	expect(await operation.run({ op: "pause" }, context)).toMatchObject({ kind: "rejected", refusal_code: "PACE-CODE", result: { details: { status: "rejected" } } });
	p.capabilities.splice(0);
	await expect(operation.run({ op: "resume" }, context)).rejects.toMatchObject({ capability: "paceTime" });
	expect(p.paceTime).toHaveBeenCalledTimes(2);
	expect(createPaceTimeOperations(p.port, options)).toEqual([]);
});

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }
