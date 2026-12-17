import { SessionDispatcher } from "../node/daemon.ts";
import { getToolContract } from "@spellkave/tool-contracts";
import { createSpellkaveTools } from "@spellkave/play-tools";
import { createActingContextTool, createActingContextSelector, callerToolAuthority } from "../acting-context.ts";
import { expect, it, vi } from "vitest";
import { snapshotDbFromRows, type RowFixtureTables } from "@spellkave/world-client/testing";
import type { SpellkaveSession } from "@spellkave/world-client";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createCallerSessionOperationTools } from "../authoring/index.ts";
import type { LiveSession } from "../session.ts";

function fixture() {
	const identity = { toHexString: () => "mine" };
	const rows: RowFixtureTables = {
		world_time: [{ tick: 1n }], actor_identity: [{ actorId: 1n, identity: identity as never, role: "primary" }, { actorId: 2n, identity: identity as never, role: "presence" }],
		actor: [{ actorId: 1n, currentBody: 10n }, { actorId: 2n, currentBody: 20n }], entity: [{ entityId: 10n, name: "Caller", kind: "actor" }],
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		capability: [], role_binding: [{ subject: "mine", presenceEntityId: 20n, bindingId: "presence", realisedAtTick: 0n }], role_definition: [], role_aggregation: [], config: [], outcome_template: [], affordance_template: [],
	};
	const owner = new AbortController();
	const liveDb = () => Object.fromEntries(Object.entries(snapshotDbFromRows(rows)).map(([name, handle]) => [name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), handle]));
	const session = { conn: { identity, isActive: true, db: liveDb() }, readsAsPublisher: false } as unknown as SpellkaveSession;
	const close = vi.fn();
	const live = { session, binding: { url: "offline", db: "fixture", identity: "mine", actorId: "10" }, actorId: "10", world: { signal: owner.signal }, close } as unknown as LiveSession;
	const player = { db: () => snapshotDbFromRows(rows), act: { actorId: "10" } };
	const invocation = { host: createMemoryOperationHost(), config: {}, signal: owner.signal };
	return { live, player, invocation, rows, owner, close, refresh() { Object.assign(session.conn, { db: liveDb() }); } };
}
function tool(binding: ReturnType<typeof createCallerSessionOperationTools>, name: string) {
	const found = binding.tools().find(tool => tool.name === name);
	if (!found) throw new Error(`Missing ${name}`);
	return found;
}

it("retains canonical metadata on the authority-selected roster", () => {
	const f = fixture();
	const native = createCallerSessionOperationTools(f.live, f.player, f.invocation);
	for (const { execute: _execute, parameters, ...descriptor } of native.tools()) {
		const { parameters: _catalogSchema, ...metadata } = getToolContract(descriptor.name);
		expect(descriptor).toEqual(metadata);
		expect(parameters).toMatchObject({ type: "object" });
	}
	expect(native.tools().map(tool => tool.name)).toContain("spellkave_self_summary");
	native.close(); expect(f.close).not.toHaveBeenCalled();
});

it("returns the original read results and keeps the held world open", async () => {
	const f = fixture();
	const native = createCallerSessionOperationTools(f.live, f.player, f.invocation);
	const raw = [...createSpellkaveTools(sessionInvocation(f.player)), createActingContextTool(sessionInvocation({ authority: () => callerToolAuthority(f.live.session, f.live.actorId), selector: () => createActingContextSelector(f.live.session, { boundBodyId: f.live.actorId }) }))];
	for (const name of ["spellkave_self_summary", "spellkave_acting_context"]) {
		const prior = raw.find(tool => tool.name === name)!;
		expect(await tool(native, name).execute("read", {} as never)).toEqual(await prior.execute("read", {} as never));
	}
	native.close(); expect(f.close).not.toHaveBeenCalled();
});

it("retains malformed_args receipts for classified act schema errors before selecting a body", async () => {
	const f = fixture(), native = createCallerSessionOperationTools(f.live, f.player, f.invocation);
	const result = await tool(native, "spellkave_move").execute("invalid", { edge_id: [] } as never);
	expect(result.details).toMatchObject({ receipt: { status: "rejected", outcome: "rejected", host_code: "malformed_args" } });
	expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual(result.details);
	native.close();
});

it("rechecks revoked authority on a cached native tool without opening another connection", async () => {
	const f = fixture(), native = createCallerSessionOperationTools(f.live, f.player, f.invocation);
	const held = tool(native, "spellkave_self_summary");
	Object.assign(f.rows, { actor_identity: [] }); f.refresh();
	expect(native.tools().some(tool => tool.name === held.name)).toBe(false);
	await expect(held.execute("revoked", {} as never)).rejects.toThrow("authority_unavailable");
	native.close(); expect(f.close).not.toHaveBeenCalled();
});

it.each(["owner", "binding"] as const)("refuses native calls after %s close", async kind => {
	const f = fixture(), native = createCallerSessionOperationTools(f.live, f.player, f.invocation);
	const held = tool(native, "spellkave_self_summary");
	if (kind === "owner") f.owner.abort(); else native.close();
	await expect(held.execute("closed", {} as never)).rejects.toMatchObject({ reason: "aborted" });
	native.close(); expect(f.close).not.toHaveBeenCalled();
});

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }

it("returns a field-specific argument error to an agent passing extra trace_detail fields", async () => {
	const f = fixture();
	const trace = createSpellkaveTools(sessionInvocation(f.player)).find(tool => tool.name === "spellkave_trace_detail")!;
	const execute = vi.spyOn(trace, "execute");
	const dispatcher = new SessionDispatcher({ binding: f.live.binding, tools: [trace] });
	const response = await dispatcher.handle({ id: 1, op: "invoke", tool: trace.name, args: { rev: "revision", handle: "t:1", unexpected: "listing-only" } });
	expect(response).toMatchObject({ ok: false, error: { code: "bad_request", message: expect.stringContaining("/unexpected") } });
	expect(execute).not.toHaveBeenCalled();
});

it("discovers the shared applyset operation for an assigned owner without publisher rights", () => {
	const f = fixture();
	const binding = createCallerSessionOperationTools(f.live, f.player, f.invocation);
	const names = () => binding.tools().map(tool => tool.name);
	expect(names()).not.toContain("spellkave_applyset_apply");
	Object.assign(f.live.session, { readsAsWorldAdmin: true });
	expect(names()).toContain("spellkave_applyset_apply");
	expect(names()).not.toContain("spellkave_export");
	expect(callerToolAuthority(f.live.session).publisher).toBe(false);
	Object.assign(f.live.session, { readsAsWorldAdmin: false });
	expect(names()).not.toContain("spellkave_applyset_apply");
});

it("per-call abort through caller wrappers leaves the held native binding usable", async () => {
	const f = fixture(), native = createCallerSessionOperationTools(f.live, f.player, f.invocation);
	const held = tool(native, "spellkave_self_summary");
	await expect(held.execute("cancelled", {} as never, { signal: AbortSignal.abort() })).rejects.toMatchObject({ reason: "aborted" });
	await expect(held.execute("next", {} as never)).resolves.toHaveProperty("content");
	expect(f.owner.signal.aborted).toBe(false);
	native.close(); expect(f.close).not.toHaveBeenCalled();
});
