import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { type AuthorToolContext, createAuthorFacingBoundTools } from "@spellkave/author-tools";
import type { ExploreRequest } from "@spellkave/tool-contracts";
import { createInstanceProjector } from "@spellkave/world-manifest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bindCallerOperations } from "../session-operation-tools.ts";
import { createCallerSessionOperationTools } from "../caller-tools";

vi.mock("@spellkave/world-client", async (original) => ({
	...await original<typeof import("@spellkave/world-client")>(),
	// A world holding only the core bundle: every other table exists and is empty.
	snapshotDb: () =>
		new Proxy({}, {
			get: (_db, name) => {
				const rows = name === "modBundle" || name === "mod_bundle"
					? [{ bundleId: "core", displayName: "Core", author: "spellkave", version: "1", dependsOn: "" }]
					: [];
				return { iter: () => rows[Symbol.iterator](), count: () => rows.length };
			},
		}),
	manifestApplyHandles: () => ({}),
	subscribeLiveManifestApplyWait: async () => {},
	enqueueAndWaitManifestApply: vi.fn(),
}));
vi.mock("../session-operation-tools.ts", () => ({ bindCallerOperations: vi.fn(() => []) }));
// The caller-scoped isolated caches the session package serves, one mock per port; no server.
type ScopedMock = { read: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; extraTables: boolean };
const ports = vi.hoisted(() => [] as ScopedMock[]);
vi.mock("../live-scoped-instance-port", () => ({
	createLiveScopedSnapshotPort: (deps: { extraTables?: object }) => {
		const port = { read: vi.fn(async () => scopedSnapshot(["binding"])), close: vi.fn(), extraTables: deps.extraTables !== undefined };
		ports.push(port);
		return port;
	},
}));
function scopedSnapshot(authorized_scopes: string[]) {
	return {
		snapshot: {
			config: { iter: () => [{ world_instance_id: "caller-world" }] },
			explore_capability_definitions: { iter: () => [{ capabilityId: "demo/look", bundleId: "demo", displayName: "Look" }] },
		},
		source: { authorized_scopes, identity: "caller", tick: "1", connection_epoch: 1, coverage: {} },
	};
}
vi.mock("@spellkave/world-manifest", async (original) => ({
	...await original<typeof import("@spellkave/world-manifest")>(),
	createInstanceProjector: vi.fn(),
}));

beforeEach(() => {
	ports.length = 0;
	vi.mocked(createInstanceProjector).mockReturnValue({
		get: ({ kind }: { kind: string }) => ({ ok: true, kind, rows: [], tick: "1", labels: [] }),
	} as unknown as ReturnType<typeof createInstanceProjector>);
});

function callerSession(readsAsPublisher: boolean) {
	const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
	const tools = createCallerSessionOperationTools({
		session: { conn: {}, readsAsPublisher, currentWorldTick: () => 1n },
		binding: { url: "http://node.test", db: "caller-db" },
		world: { signal: invocation.signal },
	} as never, {} as never, invocation);
	const author = vi.mocked(bindCallerOperations).mock.calls.at(-1)![0].author as AuthorToolContext;
	const bound = createAuthorFacingBoundTools(author, invocation);
	const tool = (name: string) => bound.find((candidate) => candidate.name === name)!;
	const explore = async (request: ExploreRequest) =>
		((await tool("spellkave_query").execute("explore", { explore: request })) as { details: Record<string, unknown> }).details;
	// The instance reader's cache, then the explore reader's (with its catalog tables).
	const [instances, exploration] = ports;
	expect([instances?.extraTables, exploration?.extraTables]).toEqual([false, true]);
	return { tools, tool, explore, instances: instances!, exploration: exploration! };
}

// The MCP daemon and Pi caller mode build their AUTHOR context here.
describe("hosted caller session explore", () => {
	it.each([false, true])("reads live through the caller-scoped views (publisher session: %s)", async (publisher) => {
		const caller = callerSession(publisher);
		const answer = await caller.explore({ operation: "search", source: "live", collection: "definitions", kind: "capability_definitions" });
		expect(answer).toMatchObject({ ok: true, source: { source: "live", world: "caller-db" } });
		expect((answer.items as { ref: { id: string } }[]).map((row) => row.ref.id)).toEqual(["demo/look"]);
		expect(caller.exploration.read).toHaveBeenCalled();
		caller.tools.close();
		expect(caller.instances.close).toHaveBeenCalledOnce();
		expect(caller.exploration.close).toHaveBeenCalledOnce();
	});

	it("reads live when no source is given", async () => {
		const caller = callerSession(false);
		const answer = await caller.explore({ operation: "summary" });
		expect(answer).toMatchObject({ ok: true, source: { source: "live", world: "caller-db" } });
		caller.tools.close();
	});

	// A publisher session reads caller-scoped here too, so without a role binding it has no
	// scope either: the same refusal as an ordinary caller.
	it.each([false, true])("refuses live for a caller without a read scope, without a repeat (publisher session: %s)", async (publisher) => {
		const caller = callerSession(publisher);
		caller.exploration.read.mockResolvedValue(scopedSnapshot([]));
		const answer = await caller.explore({ operation: "summary" });
		expect(answer).toMatchObject({
			ok: false,
			status: "unavailable",
			reason: "reader_unavailable",
			valid: ["workspace"],
			cause: "no authorized scope",
			hint: "This identity has no authorized read scope in this world; a role binding grants one. Pick a served source: workspace.",
		});
		expect(answer).not.toHaveProperty("recovery");
		caller.tools.close();
	});

	it("reads the session scratch as the workspace source", async () => {
		const caller = callerSession(false);
		const empty = await caller.explore({ operation: "summary", source: "workspace" });
		expect(empty).toMatchObject({ ok: true, source: { source: "workspace" } });
		const written = (await caller.tool("spellkave_define_resource").execute("hp", { bundle: "caller_pack", id: "hp", min_value: 0, max_value: 10 })) as { details: unknown };
		expect(written.details).toMatchObject({ ok: true });
		const found = await caller.explore({ operation: "search", source: "workspace", text: "hp" });
		expect(found).toMatchObject({ ok: true, source: { source: "workspace" } });
		expect((found.items as { ref: { id: string } }[]).map((row) => row.ref.id)).toContain("caller_pack/hp");
		caller.tools.close();
	});

	it("throws a bad argument before choosing the source, as on a host that reads files", async () => {
		const caller = callerSession(false);
		await expect(caller.tool("spellkave_query").execute("bad", { explore: { operation: "summary", source: "local", fields: ["display_name"] } }))
			.rejects.toMatchObject({ name: "ToolArgumentValidationError", issues: [{ path: "/explore", message: "invalid_input" }] });
		caller.tools.close();
	});

	it("refuses the local source with the served ones and no repeat", async () => {
		const caller = callerSession(false);
		const answer = await caller.explore({ operation: "search", source: "local", text: "x" });
		expect(answer).toMatchObject({
			ok: false,
			status: "unavailable",
			reason: "reader_unavailable",
			error_class: "infra",
			valid: ["live", "workspace"],
			cause: "source 'local' has no reader on this host",
			hint: "Pick a served source: live, workspace.",
		});
		expect(answer).not.toHaveProperty("recovery");
		caller.tools.close();
	});
});
