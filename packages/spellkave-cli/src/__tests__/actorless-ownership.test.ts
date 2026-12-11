// keep-file(K2): production author/seed ownership, credential expiry and manifest observation through injected SDK transport.
// Contract-derived rows only; no server or recordings.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, createPublisherSqlReader, invokeLiveReducer, applyWorldManifestReducer, subscribeLiveManifestApplyWait, type SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows, type FixtureRow } from "@spellkave/world-client/testing";
import { renderManifest } from "@spellkave/world-manifest";
import { WORLD_CREDENTIAL_EXPIRED_MESSAGE } from "@spellkave/host";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCli } from "../cli";
import { connectSeedTarget } from "../seed";
import { collect } from "./helpers";
/** An empty decoded SQL answer that names its schema columns, as the world client returns it. */
function sqlAnswer(columns: string[]) {
	return Object.defineProperty([] as Record<string, unknown>[], "columns", { value: columns, enumerable: false }) as Record<string, unknown>[] & { columns: string[] };
}
vi.mock("@spellkave/world-client", async (original) => ({
	...await original<typeof import("@spellkave/world-client")>(), connect: vi.fn(),
	invokeLiveReducer: vi.fn(async () => {}), applyWorldManifestReducer: vi.fn(async () => {}),
	subscribeLiveManifestApplyWait: vi.fn(async () => {}),
	createPublisherSqlReader: vi.fn(() => async () => sqlAnswer(["manifest_key", "bundle_id", "entity_id"])),
}));
const manifest = renderManifest({ header: { bundleId: "fixture", displayName: "Fixture", author: "SDK tests", version: "1.0.0", description: "Contract fixture", dependsOn: [] } });
let directory: string;
let events: Parameters<typeof connect>[1];
let disconnect: ReturnType<typeof vi.fn>;
let digests: FixtureRow<"manifest_apply_digest">[];
const jwt = () => `e30.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 10 })).toString("base64url")}.signature`;
beforeEach(() => {
	vi.useFakeTimers(); vi.clearAllMocks();
	directory = mkdtempSync(join(tmpdir(), "cli-owner-"));
	vi.stubEnv("SPELLKAVE_HOME", directory); vi.stubEnv("SPACETIME_CONFIG_PATH", join(directory, "absent"));
	vi.stubEnv("SPELLKAVE_URL", "http://fixture.invalid"); vi.stubEnv("SPELLKAVE_DB", "world");
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", jwt());
	digests = []; disconnect = vi.fn();
	vi.mocked(connect).mockImplementation(async (_args, callbacks) => {
		events = callbacks;
		return { ready: Promise.resolve(), authenticatedIdentity: { toHexString: () => "a".repeat(64) },
			authenticatedToken: "exchanged", readsAsPublisher: true, grantProtocolSupported: true,
			currentWorldTick: () => 7n, disconnect, replaceReaderManifests: async () => {},
			conn: { db: snapshotDbFromRows({ manifest_apply_digest: digests, manifest_apply_outcome: [], world_time: [{ tick: 7n }] }) },
		} as unknown as SpellkaveSession;
	});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(directory, { recursive: true, force: true }); });

it("runs AUTHOR without an actor and closes exactly once after the observed seal", async () => {
	const captured = collect();
	const pending = runCli(["--format", "jsonl", "--live", "apply_manifest_delta", "--toml", manifest], captured.io);
	await vi.waitFor(() => expect(invokeLiveReducer, captured.out.join("\n")).toHaveBeenCalledOnce());
	expect(vi.mocked(connect).mock.calls[0]![0].connectedActorId).toBe("");
	digests.push({ manifestDigest: "sealed" }); events.onUpdate("manifest_apply_digest");
	expect(await pending).toBe(0); expect(disconnect).toHaveBeenCalledOnce();
	expect(vi.getTimerCount()).toBe(0);
});

it("stops a pending AUTHOR apply at JWT expiry with the exact CLI message and no watchdog left", async () => {
	const captured = collect();
	const pending = runCli(["--format", "jsonl", "--live", "apply_manifest_delta", "--toml", manifest], captured.io);
	await vi.waitFor(() => expect(invokeLiveReducer, captured.out.join("\n")).toHaveBeenCalledOnce());
	await vi.advanceTimersByTimeAsync(10_000);
	expect(await pending).toBe(1);
	expect(captured.out.map((line) => JSON.parse(line))).toContainEqual(expect.objectContaining({ kind: "error", message: WORLD_CREDENTIAL_EXPIRED_MESSAGE }));
	expect(disconnect).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
	digests.push({ manifestDigest: "late" }); events.onUpdate("manifest_apply_digest");
	expect(invokeLiveReducer, captured.out.join("\n")).toHaveBeenCalledOnce();
});

it("expires the production seed port, stops its observer and refuses another enqueue", async () => {
	const target = await connectSeedTarget({ url: "http://fixture.invalid", db: "world", token: jwt() });
	const pending = target.applyWorldManifest("manifest", { label: "fixture seed", tolerateAlreadyApplied: false });
	const rejected = expect(pending).rejects.toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	await vi.waitFor(() => expect(applyWorldManifestReducer).toHaveBeenCalledOnce());
	await vi.advanceTimersByTimeAsync(10_000); await rejected;
	expect(() => target.applyWorldManifest("again", { label: "again", tolerateAlreadyApplied: false })).toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	target.close(); expect(disconnect).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
});

it("bounds native-token startup by the existing one-hour local lease", async () => {
	vi.mocked(connect).mockImplementationOnce(async (_args, callbacks) => {
		events = callbacks;
		return { ready: new Promise(() => {}), disconnect } as unknown as SpellkaveSession;
	});
	const pending = connectSeedTarget({ url: "http://fixture.invalid", db: "world", token: "native-explicit" });
	const rejected = expect(pending).rejects.toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce());
	await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
	await rejected;
	expect(disconnect).toHaveBeenCalledOnce(); expect(subscribeLiveManifestApplyWait).not.toHaveBeenCalled();
	expect(vi.getTimerCount()).toBe(0);
});

it("refuses a seed root when the authored read answers with the wrong columns and no rows", async () => {
	vi.mocked(createPublisherSqlReader).mockImplementationOnce(() => async () => sqlAnswer(["wrong"]));
	const path = join(directory, "manifest.toml"); writeFileSync(path, manifest);
	const captured = collect();
	expect(await runCli(["--format", "jsonl", "seed", path], captured.io)).toBe(2);
	expect(applyWorldManifestReducer).not.toHaveBeenCalled();
	expect(captured.out.map((line) => JSON.parse(line))[0]).toMatchObject({ kind: "seed_root", status: "failed", code: "seed_loss_check_unavailable" });
	expect(disconnect).toHaveBeenCalledOnce();
});

it.each(["http://fixture.invalid/tenant/", "http://fixture.invalid/tenant"])("refuses to check a seed root under the path prefix of %s", async (url) => {
	vi.stubEnv("SPELLKAVE_URL", url);
	const path = join(directory, "manifest.toml"); writeFileSync(path, manifest);
	const captured = collect();
	expect(await runCli(["--format", "jsonl", "seed", path], captured.io)).toBe(2);
	expect(createPublisherSqlReader).not.toHaveBeenCalled();
	expect(applyWorldManifestReducer).not.toHaveBeenCalled();
	const record = captured.out.map((line) => JSON.parse(line))[0];
	expect(record).toMatchObject({ kind: "seed_root", status: "failed", code: "seed_loss_check_unavailable" });
	expect(record.detail).toContain("path prefix");
	const human = collect();
	expect(await runCli(["--format", "human", "seed", path], human.io)).toBe(2);
	const hint = human.out.join("\n");
	expect(hint).toContain("sk seed <roots...> --replace");
	expect(hint).not.toContain("publishing identity");
});

it("reads the world's entities on a root URL", async () => {
	const path = join(directory, "manifest.toml"); writeFileSync(path, manifest);
	const captured = collect();
	const pending = runCli(["--format", "jsonl", "seed", path], captured.io);
	await vi.waitFor(() => expect(applyWorldManifestReducer).toHaveBeenCalledOnce());
	expect(createPublisherSqlReader).toHaveBeenCalledOnce();
	digests.push({ manifestDigest: "sealed" }); events.onUpdate("manifest_apply_digest");
	expect(await pending).toBe(0);
});

it("prints the same expiry message from the seed command and tears down its owner", async () => {
	const path = join(directory, "manifest.toml"); writeFileSync(path, manifest);
	const captured = collect();
	const pending = runCli(["--format", "jsonl", "seed", path], captured.io);
	await vi.waitFor(() => expect(applyWorldManifestReducer).toHaveBeenCalledOnce());
	await vi.advanceTimersByTimeAsync(10_000);
	expect(await pending).toBe(1);
	expect(captured.out.map((line) => JSON.parse(line))).toContainEqual(expect.objectContaining({ kind: "error", message: WORLD_CREDENTIAL_EXPIRED_MESSAGE }));
	expect(disconnect).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
});

it("interrupts the production AUTHOR connector and disposes its owner and listener once", async () => {
	let entered!: () => void;
	const enqueued = new Promise<void>(resolve => { entered = resolve; });
	vi.mocked(invokeLiveReducer).mockImplementationOnce(async () => { entered(); });
	let interrupt!: () => void;
	const unsubscribe = vi.fn(); const captured = collect();
	const pending = runCli(["--format", "jsonl", "--live", "apply_manifest_delta", "--toml", manifest], captured.io, undefined, undefined, {
		authorInvocation: { interrupts: { subscribe(listener) { interrupt = listener; return unsubscribe; } } },
	});
	await enqueued; interrupt();
	expect(await pending).toBe(1);
	expect(disconnect).toHaveBeenCalledOnce(); expect(unsubscribe).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
	expect(captured.out.map(line => JSON.parse(line))).toEqual([expect.objectContaining({ kind: "error", scope: "infra", message: "Operation cancelled." })]);
});
