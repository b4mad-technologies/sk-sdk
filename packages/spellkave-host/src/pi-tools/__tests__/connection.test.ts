import { beforeEach, describe, expect, it, vi } from "vitest";
import { openPiConnection } from "../connection.ts";
import { openSession } from "../../session.ts";
import { openWorldAuthorBinding } from "../../world-author-ports.ts";
import { createCallerPiTools, createLocalPublisherPiTools } from "../index.ts";
import { SeatUnavailable } from "../profile.ts";

vi.mock("../../session.ts", () => ({ openSession: vi.fn() }));
vi.mock("../../world-author-ports.ts", () => ({ openWorldAuthorBinding: vi.fn(), createWorldAuthorManifestPort: () => ({ applyDelta: vi.fn(), exportManifest: vi.fn() }) }));
vi.mock("../../world-manifest.ts", () => ({ observeWorldManifestApply: vi.fn() }));
vi.mock("../../world-publisher.ts", () => ({ createWorldPublisherSqlReader: () => vi.fn() }));
vi.mock("@spellkave/world-manifest", () => ({ readPublisherSnapshot: vi.fn(async () => ({})), createOwnerInstanceRead: () => ({ get: vi.fn(), describe: vi.fn() }) }));
vi.mock("../../authoring/live-exploration-port.ts", () => ({ createLiveExplorationPort: () => ({ close: vi.fn() }) }));
vi.mock("../../authoring/live-author-target.ts", () => ({ createLiveAuthorTarget: vi.fn() }));
vi.mock("../../authoring/live-can-i-port.ts", () => ({ createLiveCanIPort: vi.fn() }));
vi.mock("@spellkave/world-client", () => ({ liveReducerPorts: vi.fn(), snapshotDb: vi.fn() }));
vi.mock("../index.ts", () => ({ createCallerPiTools: vi.fn(), createLocalPublisherPiTools: vi.fn() }));

beforeEach(() => vi.resetAllMocks());
function fixture() {
	const close = vi.fn();
	const session = { conn: {}, worldEvents: {}, currentWorldTick: () => 0 };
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
	return { pi, options, adapter, close, lifetime };
}
describe("host connection composition (offline fakes)", () => {
	it("opens exactly one caller with authority tools, caps replies at 8s and closes both owners", async () => {
		const f = fixture(); const connection = await openPiConnection(f.pi, f.options);
		expect(openSession).toHaveBeenCalledOnce();
		expect(openSession).toHaveBeenCalledWith({ url: f.options.profile.url, db: "offline", actorId: "hero", identity: "pi-caller" },
			expect.objectContaining({ token: "opaque-private-token", authorityTools: true, leaseExpiresAt: expect.any(Number) }));
		expect(JSON.stringify(vi.mocked(openSession).mock.calls[0]![0])).not.toContain("token");
		expect(createCallerPiTools).toHaveBeenCalledWith(f.pi, expect.objectContaining({ role: "PLAYER",
			playerContext: expect.objectContaining({ worldEvents: expect.objectContaining({ replyDelivery: "bundled", replyWindowCapMs: 8000 }) }) }));
		connection.close(); expect(f.close).toHaveBeenCalled(); expect(f.adapter.close).toHaveBeenCalledOnce();
		expect(openWorldAuthorBinding).not.toHaveBeenCalled();
	});
	it("caller dm does not enable publisher mode implicitly", async () => {
		const f = fixture(); await openPiConnection(f.pi, { ...f.options, role: "AUTHOR" });
		expect(createCallerPiTools).toHaveBeenCalledWith(f.pi, expect.objectContaining({ role: "AUTHOR" }));
		expect(createLocalPublisherPiTools).not.toHaveBeenCalled();
	});
	it("refuses hosted publisher targets and player publisher requests before opening any connection", async () => {
		const f = fixture();
		await expect(openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true, profile: { ...f.options.profile, url: "https://hosted.invalid" } })).rejects.toThrow("loopback");
		await expect(openPiConnection(f.pi, { ...f.options, localPublisher: true })).rejects.toThrow("only available to dm");
		expect(openWorldAuthorBinding).not.toHaveBeenCalled(); expect(openSession).not.toHaveBeenCalled();
	});
	it("composes local publisher via the existing adapter and closes on setup failure", async () => {
		const f = fixture();
		await openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true });
		expect(createLocalPublisherPiTools).toHaveBeenCalledWith(f.pi, expect.objectContaining({ enabled: true }));
		expect(createCallerPiTools).not.toHaveBeenCalled();
		vi.mocked(createLocalPublisherPiTools).mockImplementationOnce(() => { throw new Error("publisher_required"); });
		await expect(openPiConnection(f.pi, { ...f.options, role: "AUTHOR", localPublisher: true })).rejects.toThrow("publisher_required");
		expect(f.close).toHaveBeenCalled();
	});
	it("reports an absent live body as no seat and closes when cancelled during open", async () => {
		const f = fixture();
		vi.mocked(openSession).mockRejectedValueOnce(Object.assign(new Error("private actor"), { phase: "resolve_actor" }));
		await expect(openPiConnection(f.pi, f.options)).rejects.toBeInstanceOf(SeatUnavailable);
		f.lifetime.abort();
		await expect(openPiConnection(f.pi, f.options)).rejects.toThrow();
		expect(f.close).toHaveBeenCalled(); expect(createCallerPiTools).not.toHaveBeenCalled();
	});
});
