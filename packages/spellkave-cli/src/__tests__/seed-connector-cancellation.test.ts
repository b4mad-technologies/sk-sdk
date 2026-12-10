import { beforeEach, expect, it, vi } from "vitest";
const ports = vi.hoisted(() => ({ open: vi.fn(), seed: vi.fn(), close: vi.fn() }));
vi.mock("@spellkave/host", () => ({ openWorldBinding: ports.open, createWorldSeedPort: ports.seed }));
vi.mock("@spellkave/host/node", () => ({ validateLocalCredential: () => "test-token", localCredentialLeaseDeadline: () => 60_000 }));
import { connectSeedTarget } from "../seed.ts";
const resolved = { url: "offline", db: "test", token: "test-token" };
beforeEach(() => { vi.resetAllMocks(); ports.open.mockResolvedValue({ close: ports.close }); ports.seed.mockResolvedValue({ applyWorldManifest: vi.fn() }); });

it("closes the production seed owner once on abort and tolerates later host cleanup", async () => {
	const controller = new AbortController();
	const target = await connectSeedTarget(resolved, { signal: controller.signal });
	controller.abort(); await target.close(); await target.close();
	expect(ports.close).toHaveBeenCalledOnce();
});

it("disposes a world that arrives after cancellation before provisioning a seed port", async () => {
	let finish!: (world: { close(): void }) => void;
	ports.open.mockReturnValue(new Promise(resolve => { finish = resolve; }));
	const controller = new AbortController(), running = connectSeedTarget(resolved, { signal: controller.signal });
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	controller.abort(); finish({ close: ports.close }); await rejected;
	expect(ports.close).toHaveBeenCalledOnce(); expect(ports.seed).not.toHaveBeenCalled();
});

it("pre-abort performs no connection acquisition", async () => {
	const controller = new AbortController(); controller.abort();
	await expect(connectSeedTarget(resolved, { signal: controller.signal })).rejects.toMatchObject({ reason: "aborted" });
	expect(ports.open).not.toHaveBeenCalled();
});
