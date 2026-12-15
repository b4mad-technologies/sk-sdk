import { reportConnectionDiagnostic } from "../../node/connection-diagnostics.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPiConnection } from "../connection.ts";
import { openSession } from "../../session.ts";
import { openWorldAuthorBinding } from "../../world-author-ports.ts";
import { createScopedInstanceRead, readPublisherSnapshot } from "@spellkave/world-manifest";
import { createCallerPiTools, createLocalPublisherPiTools } from "../index.ts";
import { createWorldPublisherSqlReader } from "../../world-publisher.ts";
import { createLiveScopedSnapshotPort } from "../../authoring/live-scoped-instance-port.ts";
import { SeatUnavailable } from "../profile.ts";
import { createAuthorFacingBoundTools, explore } from "@spellkave/author-tools";
import { AUTHOR_FINDINGS_WHERE, readAuthorFindings } from "../../node/author-findings.ts";

vi.mock("../../session.ts", () => ({ openSession: vi.fn() }));
vi.mock("../../world-author-ports.ts", () => ({ openWorldAuthorBinding: vi.fn(), createWorldAuthorManifestPort: () => ({ applyDelta: vi.fn(), exportManifest: vi.fn() }) }));
vi.mock("../../world-manifest.ts", () => ({ observeWorldManifestApply: vi.fn() }));
vi.mock("../../world-publisher.ts", () => ({ createWorldPublisherSqlReader: vi.fn(() => vi.fn()) }));
vi.mock("@spellkave/world-manifest", () => ({ readPublisherSnapshot: vi.fn(async () => ({})), createOwnerInstanceRead: () => ({ get: vi.fn(), describe: vi.fn() }), createScopedInstanceRead: vi.fn(() => ({ get: vi.fn(), describe: vi.fn() })) }));
// A live reader that answers like a fresh world: a snapshot without rows.
vi.mock("../../authoring/live-exploration-port.ts", async () => {
	const { projectExplorationManifest } = await import("@spellkave/author-tools");
	return { createLiveExplorationPort: () => ({ close: vi.fn(), readsAsPublisher: true,
		snapshot: async () => projectExplorationManifest({}, { source: "live", source_id: "world", world: "offline", world_instance: "w", connection_epoch: "1" }) }) };
});
vi.mock("../../authoring/live-scoped-instance-port.ts", () => ({ createLiveScopedSnapshotPort: vi.fn(() => ({ read: vi.fn(), close: vi.fn() })) }));
vi.mock("../../authoring/live-author-target.ts", () => ({ createLiveAuthorTarget: vi.fn() }));
vi.mock("../../authoring/live-can-i-port.ts", () => ({ createLiveCanIPort: vi.fn() }));
vi.mock("@spellkave/world-client", () => ({ liveReducerPorts: vi.fn(), snapshotDb: vi.fn() }));
vi.mock("../index.ts", () => ({ createCallerPiTools: vi.fn(), createLocalPublisherPiTools: vi.fn() }));

beforeEach(() => vi.resetAllMocks());
function fixture() {
	const close = vi.fn();
	const session = { readsAsPublisher: true, readsAsWorldAdmin: true, conn: {}, worldEvents: {}, currentWorldTick: () => 0 };
	const live = { session, actorId: "hero", onUpdate: vi.fn(), close };
	vi.mocked(openSession).mockResolvedValue(live as never);
	const world = { session, snapshot: () => ({}), close };
	vi.mocked(openWorldAuthorBinding).mockResolvedValue(world as never);
	const adapter = { refresh: vi.fn(() => ["spellkave_scene"]), close: vi.fn() };
	vi.mocked(createCallerPiTools).mockReturnValue(adapter);
	vi.mocked(createLocalPublisherPiTools).mockReturnValue(adapter);
	const pi = { registerTool: vi.fn(), setActiveTools: vi.fn() };
	const lifetime = new AbortController();
	const options = { role: "PLAYER" as const, localPublisher: false, signal: lifetime.signal,
		profile: { url: "http://127.0.0.1:3000", db: "offline", actorId: "hero", token: "opaque-private-token" } };
	return { pi, options, adapter, close, lifetime, session };
}
describe("host connection composition (offline fakes)", () => {
	it("opens exactly one caller with authority tools, caps replies at 8s and closes both owners", async () => {
		const f = fixture(); const connection = await openPiConnection(f.pi, f.options);
		expect(openSession).toHaveBeenCalledOnce();
		expect(openSession).toHaveBeenCalledWith({ url: f.options.profile.url, db: "offline", actorId: "hero", identity: "pi-caller" },
			expect.objectContaining({ token: "opaque-private-token", onDiagnostic: reportConnectionDiagnostic, authorityTools: true, leaseExpiresAt: expect.any(Number) }));
		expect(JSON.stringify(vi.mocked(openSession).mock.calls[0]![0])).not.toContain("token");
		expect(createCallerPiTools).toHaveBeenCalledWith(expect.objectContaining({ registerTool: expect.any(Function) }), expect.objectContaining({ role: "PLAYER",
			playerContext: expect.objectContaining({ worldEvents: expect.objectContaining({ replyDelivery: "bundled", replyWindowCapMs: 8000 }) }) }));
		connection.close(); expect(f.close).toHaveBeenCalled(); expect(f.adapter.close).toHaveBeenCalledOnce();
		expect(openWorldAuthorBinding).not.toHaveBeenCalled();
	});
	it("caller dm does not enable publisher mode implicitly", async () => {
		const f = fixture(); await openPiConnection(f.pi, { ...f.options, role: "AUTHOR" });
		expect(createCallerPiTools).toHaveBeenCalledWith(expect.objectContaining({ registerTool: expect.any(Function) }), expect.objectContaining({ role: "AUTHOR" }));
		expect(createLocalPublisherPiTools).not.toHaveBeenCalled();
	});
	it("refuses player owner requests before opening any connection", async () => {
		const f = fixture();
		await expect(openPiConnection(f.pi, { ...f.options, owner: true })).rejects.toThrow("only available to dm");
		expect(openWorldAuthorBinding).not.toHaveBeenCalled(); expect(openSession).not.toHaveBeenCalled();
	});
	it("refuses a non-admin with the next step before constructing tools or inspection", async () => {
		const f = fixture(); f.session.readsAsPublisher = false; f.session.readsAsWorldAdmin = false;
		await expect(openPiConnection(f.pi, { ...f.options, role: "AUTHOR", owner: true }))
			.rejects.toThrow("you do not own this world; ask the operator to assign you as owner");
		expect(createLocalPublisherPiTools).not.toHaveBeenCalled();
		expect(createWorldPublisherSqlReader).not.toHaveBeenCalled();
		expect(f.close).toHaveBeenCalled();
	});
	it.each(["owner", "localPublisher"])("opens a hosted owner through %s with scoped readers and no publisher SQL", async flag => {
		const f = fixture(); f.session.readsAsPublisher = false;
		const connection = await openPiConnection(f.pi, { ...f.options, role: "AUTHOR", [flag]: true,
			profile: { ...f.options.profile, url: "https://hosted.invalid" } });
		expect(createWorldPublisherSqlReader).not.toHaveBeenCalled();
		expect(readPublisherSnapshot).not.toHaveBeenCalled();
		expect(createLiveScopedSnapshotPort).toHaveBeenCalled();
		expect(createScopedInstanceRead).toHaveBeenCalled();
		expect(createLocalPublisherPiTools).toHaveBeenCalled();
		connection.close();
		expect(vi.mocked(createLiveScopedSnapshotPort).mock.results[0]!.value.close).toHaveBeenCalled();
	});
	it("composes local publisher via the existing adapter and closes on setup failure", async () => {
		const f = fixture();
		await openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true });
		expect(openWorldAuthorBinding).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ onDiagnostic: reportConnectionDiagnostic }));
		expect(createLocalPublisherPiTools).toHaveBeenCalledWith(expect.objectContaining({ registerTool: expect.any(Function) }), expect.objectContaining({ enabled: true }));
		expect(createCallerPiTools).not.toHaveBeenCalled();
		vi.mocked(createLocalPublisherPiTools).mockImplementationOnce(() => { throw new Error("publisher_required"); });
		await expect(openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true })).rejects.toThrow("publisher_required");
		expect(f.close).toHaveBeenCalled();
	});
	it("gives the local publisher the shared explore builder: fresh live, the session scratch, no local target", async () => {
		const f = fixture();
		const connection = await openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true });
		const { exploration } = vi.mocked(createLocalPublisherPiTools).mock.calls[0]![1].author;
		const reads = vi.mocked(readPublisherSnapshot).mock.calls.length;
		expect(await explore(exploration, { operation: "summary" })).toMatchObject({ ok: true, source: { source: "live" } });
		// The instance snapshot is read again for this answer, not reused from connection open.
		expect(vi.mocked(readPublisherSnapshot).mock.calls.length).toBe(reads + 1);
		const scratch = await explore(exploration, { operation: "summary", source: "workspace" });
		expect(scratch).toMatchObject({ ok: true, source: { source: "workspace" } });
		const local = await explore(exploration, { operation: "summary", source: "local" });
		expect(local).toMatchObject({ ok: false, reason: "reader_unavailable", valid: ["live", "workspace"] });
		expect(local.recovery).toBeUndefined();
		connection.close();
	});
	it("reports an absent live body as no seat and closes when cancelled during open", async () => {
		const f = fixture();
		vi.mocked(openSession).mockRejectedValueOnce(Object.assign(new Error("private actor"), { phase: "resolve_actor" }));
		await expect(openPiConnection(f.pi, f.options)).rejects.toBeInstanceOf(SeatUnavailable);
		f.lifetime.abort();
		await expect(openPiConnection(f.pi, f.options)).rejects.toThrow();
		expect(openSession).toHaveBeenCalledOnce(); expect(createCallerPiTools).not.toHaveBeenCalled();
	});
});

it("retains author scratch and metrics sequence when the local publisher lease is replaced", async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	try {
		vi.setSystemTime(0);
		const f = fixture(); const measure = vi.fn();
		const connection = await openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true, measure });
		const first = vi.mocked(createLocalPublisherPiTools).mock.calls[0]![1];
		first.author.workspace!.writeToml!("[bundle]\nid='kept'\n");
		const row = { format: "spellkave-pi-size/v1" as const, call: 1, tool: "spellkave_docs", input: { characters: 0, estimatedTokens: 0 }, result: { characters: 0, estimatedTokens: 0 }, failed: false };
		first.measure!(row);
		vi.setSystemTime(3_600_001); await connection.refresh();
		const second = vi.mocked(createLocalPublisherPiTools).mock.calls[1]![1];
		expect(second.author.workspace!.readToml!()).toBe("[bundle]\nid='kept'\n"); second.measure!(row);
		// The same scratch keeps the same workspace source, so earlier references still hold.
		const id = async (call: typeof first) =>
			(await explore(call.author.exploration, { operation: "summary", source: "workspace" })).source.source_id;
		expect(await id(second)).toBe(await id(first));
		expect(measure.mock.calls.map(([value]) => value.call)).toEqual([1, 2]);
		expect(openWorldAuthorBinding).toHaveBeenCalledTimes(2);
		connection.close();
	} finally { vi.useRealTimers(); }
});

it("keeps the caller author scratch when the caller lease is replaced", async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	try {
		vi.setSystemTime(0);
		const f = fixture();
		const connection = await openPiConnection(f.pi, { ...f.options, role: "AUTHOR" });
		vi.setSystemTime(3_600_001); await connection.refresh();
		expect(openSession).toHaveBeenCalledTimes(2);
		const [first, second] = vi.mocked(createCallerPiTools).mock.calls.map(([, options]) => options.scratch);
		expect(first).toBeDefined();
		expect(second).toBe(first);
		connection.close();
	} finally { vi.useRealTimers(); }
});

it("never extends or reconnects with an expired exp-bearing credential", async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	try {
		vi.setSystemTime(1_000);
		const f = fixture();
		const profile = { ...f.options.profile, token: `header.${btoa(JSON.stringify({ exp: 5 }))}.signature` };
		const connection = await openPiConnection(f.pi, { ...f.options, profile });
		vi.setSystemTime(4_999); await connection.refresh(); expect(openSession).toHaveBeenCalledOnce();
		vi.setSystemTime(5_000);
		await expect(connection.refresh()).rejects.toMatchObject({ reason: "credential_expired" });
		expect(openSession).toHaveBeenCalledOnce(); connection.close();
	} finally { vi.useRealTimers(); }
});

describe("Pi findings land in the local findings log", () => {
	// connection.ts resolves the state directory from process.env; point it at a temp dir.
	let home: string;
	beforeEach(() => {
		home = mkdtempSync(join(tmpdir(), "sk-pi-findings-"));
		vi.stubEnv("SPELLKAVE_HOME", home);
		vi.stubEnv("XDG_CONFIG_HOME", join(home, "c"));
		vi.stubEnv("XDG_STATE_HOME", join(home, "s"));
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(home, { recursive: true, force: true });
	});

	it("local publisher: the finding tools write a gap_report the reader counts", async () => {
		const f = fixture();
		const connection = await openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true });
		const { author, invocation } = vi.mocked(createLocalPublisherPiTools).mock.calls[0]![1];
		const declare = createAuthorFacingBoundTools(author, invocation).find((tool) => tool.name === "spellkave_declare_inexpressible")!;
		const answer = (await declare.execute("r", { reason: "no row kind" })) as { details: unknown };
		expect(answer.details).toEqual({ reason: "no row kind", recorded: true, where: AUTHOR_FINDINGS_WHERE });
		const read = readAuthorFindings();
		expect(read.gap_reports).toBe(1);
		expect(read.findings[0]?.data).toMatchObject({ surface: "pi-local-publisher", reason: "no row kind" });
		expect(JSON.stringify(read.findings)).not.toContain("opaque-private-token");
		connection.close();
	});

	it("caller mode: the caller tools get the same recorder, kept across lease renewals", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(0);
			const f = fixture();
			const connection = await openPiConnection(f.pi, { ...f.options, role: "AUTHOR" });
			vi.setSystemTime(3_600_001); await connection.refresh();
			const [first, second] = vi.mocked(createCallerPiTools).mock.calls.map(([, options]) => options);
			expect(second!.onFinding).toBe(first!.onFinding);
			// The caller roster builds its AUTHOR context with this port; run the real tool on it.
			const gap = createAuthorFacingBoundTools({ workspace: second!.scratch!.workspace, onFinding: second!.onFinding }, second!.invocation)
				.find((tool) => tool.name === "spellkave_note_doc_gap")!;
			const answer = (await gap.execute("g", { doc: "d", expected: "e", actual: "a" })) as { details: unknown };
			expect(answer.details).toEqual({ doc: "d", expected: "e", actual: "a", recorded: true, where: AUTHOR_FINDINGS_WHERE });
			expect(readAuthorFindings().findings[0]?.data).toMatchObject({ surface: "pi-caller", tool: "spellkave_note_doc_gap" });
			connection.close();
		} finally { vi.useRealTimers(); }
	});
});
