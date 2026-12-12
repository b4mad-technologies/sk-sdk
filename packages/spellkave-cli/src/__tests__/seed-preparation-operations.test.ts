import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";
import { fileURLToPath } from "node:url";
import { applySeedRoots, createSeedOperations, createPreparationOperations, prepareAuthoring, UsageError,
	type SeedServices, type SeedTarget, type SeedInvocation, type AuthoringPreparationPorts } from "../index.ts";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";
import { createRecordIo } from "../output.ts";

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function interrupts() {
	const listeners = new Set<() => void>();
	return { listeners, subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }, fire() { for (const listener of listeners) listener(); } };
}
// Each fake root is an empty manifest naming the root in a comment: it parses and names no bundle.
const tomlOf = (name: string) => `#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0" # ${name}`;
const root = (name: string) => ({ root: name, manifestPath: `/${name}/manifest.toml`, includes: [], toml: tomlOf(name), bytes: name.length, sha256: `hash-${name}` });
const readAuthoredEntityKeys = async () => ({ available: true as const, keys: new Map<string, string[]>() });
function services(): SeedServices { return { flatten: vi.fn(async name => root(name)), apply: applySeedRoots }; }
const context: OperationContext = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
function invocation(target: SeedTarget, names = ["a", "b"]): SeedInvocation { return { target, roots: names.map(root), records: [], db: "test" }; }
function nativeContext(client: SeedInvocation, signal = context.signal): OperationContext<"per-call", SeedInvocation> {
	return { ...context, signal, world: { kind: "per-call", connection: { url: "offline", db: "test", profile: undefined }, client } };
}
beforeEach(() => {
	vi.stubEnv("SPELLKAVE_HOME", "/missing-seed-operation-tests"); vi.stubEnv("SPELLKAVE_URL", "http://world.invalid:3000");
	vi.stubEnv("SPELLKAVE_DB", "test"); vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", "test-token");
});
afterEach(() => { vi.unstubAllEnvs(); });

it("preflights every root before acquisition, including a malformed later root", async () => {
	const source = services(), connectSeed = vi.fn();
	vi.mocked(source.flatten).mockImplementation(async name => { if (name === "b") throw new UsageError("bad later root"); return root(name); });
	const io = collect();
	expect(await runCli(["--format", "json", "seed", "a", "b"], io.io, undefined, undefined, { seedServices: source, connectSeed })).toBe(1);
	expect(source.flatten).toHaveBeenCalledTimes(2); expect(connectSeed).not.toHaveBeenCalled();
	expect(JSON.parse(io.out[0]!)).toEqual({ kind: "error", scope: "usage", message: "bad later root" });
});

it("dry-run has no grant or connector and returns every durable planned root", async () => {
	const source = services(), connectSeed = vi.fn(), io = collect();
	expect(await runCli(["--format", "json", "seed", "a", "b", "--dry-run"], io.io, undefined, undefined, { seedServices: source, connectSeed })).toBe(0);
	expect(connectSeed).not.toHaveBeenCalled();
	expect(io.out.map(line => JSON.parse(line))).toEqual([
		...(["a", "b"].map(name => ({ kind: "seed_root", root: name, includes: 0, bytes: 1, sha256: `hash-${name}`, status: "planned" }))),
		{ kind: "seed_result", ok: true, dry_run: true, roots: 2 },
	]);
	expect(createSeedOperations(source).dryRun.world).toBe("none");
});

it("retains partial refusal as a typed rejection with all prior root records", async () => {
	const target: SeedTarget = { applyWorldManifest: vi.fn().mockResolvedValueOnce({ ok: true, digest: "sealed" }).mockResolvedValueOnce({ ok: false, detail: "refused" }), readAuthoredEntityKeys, close: vi.fn() };
	const result = await createSeedOperations(services()).seed.run({ roots: ["a", "b"], tolerateApplied: false }, nativeContext(invocation(target)));
	expect(result).toMatchObject({ kind: "rejected", code: "seed_refused", result: { ok: false, total: 2, db: "test", roots: [
		expect.objectContaining({ root: "a", status: "applied", digest: "sealed" }), expect.objectContaining({ root: "b", status: "failed", detail: "refused" }),
	] } });
	expect(target.close).not.toHaveBeenCalled();
});

it("streams per-root messages to stderr but defers durable stdout until awaited close", async () => {
	const closing = deferred<void>(), finish = deferred<void>(), second = deferred<void>(), continueApply = deferred<void>();
	const events = interrupts(), source = services(), io = collect();
	const close = vi.fn(async () => { closing.resolve(); await finish.promise; });
	const apply = vi.fn(async (toml: string) => { if (toml === tomlOf("b")) { second.resolve(); await continueApply.promise; } return { ok: true as const, digest: toml.slice(-1) }; });
	const running = runCli(["--format", "json", "seed", "a", "b"], io.io, undefined, undefined, { seedServices: source, connectSeed: async () => ({ applyWorldManifest: apply, readAuthoredEntityKeys, close }), invocation: { interrupts: events } });
	await second.promise; expect(io.err.join("\n")).toContain("Seed root a: applied"); expect(io.out).toEqual([]);
	continueApply.resolve(); await closing.promise; expect(io.out).toEqual([]); expect(events.listeners.size).toBe(1);
	finish.resolve(); expect(await running).toBe(0); expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
	expect(io.out.map(line => JSON.parse(line))).toEqual([
		...(["a", "b"].map(name => ({ kind: "seed_root", root: name, includes: 0, bytes: 1, sha256: `hash-${name}`, status: "applied", digest: name }))),
		{ kind: "seed_result", ok: true, db: "test", roots: 2, applied: 2, already_applied: 0 },
	]);
});

it.each(["cancel", "transport"] as const)("%s after an applied root retains its full partial value as the error cause", async failure => {
	const controller = new AbortController(), second = deferred<void>(), finish = deferred<void>();
	const target: SeedTarget = { close: vi.fn(), readAuthoredEntityKeys, async applyWorldManifest(toml) {
		if (toml === tomlOf("a")) return { ok: true };
		second.resolve(); await finish.promise; throw new Error("transport failed");
	} };
	const running = createSeedOperations(services()).seed.run({ roots: ["a", "b"], tolerateApplied: false }, nativeContext(invocation(target), controller.signal));
	const rejected = expect(running).rejects.toMatchObject({ reason: failure === "cancel" ? "aborted" : "connection",
		message: expect.stringContaining(`${failure === "cancel" ? "cancelled" : "failed"} after 1 of 2 roots applied: a`),
		cause: { ok: false, total: 2, roots: [expect.objectContaining({ root: "a", status: "applied" })] } });
	await second.promise; if (failure === "cancel") controller.abort(); finish.resolve(); await rejected;
});

it.each(["body", "close"] as const)("CLI interruption during %s reports prior writes, awaits close and restores listeners", async phase => {
	const events = interrupts(), started = deferred<void>(), finish = deferred<void>(), io = collect();
	const close = vi.fn(async () => { if (phase === "close") { started.resolve(); await finish.promise; } });
	const running = runCli(["--format", "json", "seed", "a", "b"], io.io, undefined, undefined, { seedServices: services(), invocation: { interrupts: events },
		connectSeed: async () => ({ close, readAuthoredEntityKeys, async applyWorldManifest(toml, options) {
			if (phase === "body" && toml === tomlOf("b")) { started.resolve(); await new Promise<void>(resolve => options.signal!.addEventListener("abort", () => resolve(), { once: true })); throw new Error("cancelled"); }
			return { ok: true };
		} }) });
	await started.promise; expect(io.out).toEqual([]); events.fire(); finish.resolve(); expect(await running).toBe(1);
	expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
	expect(JSON.parse(io.out[0]!)).toMatchObject({ kind: "error", scope: "infra", message: expect.stringContaining(`after ${phase === "body" ? 1 : 2} of 2 roots applied`) });
});

it("cancellation during acquisition closes a late target exactly once without applying", async () => {
	const acquired = deferred<SeedTarget>(), opened = deferred<void>(), events = interrupts(), close = vi.fn(), apply = vi.fn(), io = collect();
	const running = runCli(["--format", "json", "seed", "a"], io.io, undefined, undefined, { seedServices: services(), invocation: { interrupts: events },
		connectSeed: async (_, options) => { expect(options?.signal.aborted).toBe(false); opened.resolve(); return acquired.promise; } });
	await opened.promise; events.fire(); acquired.resolve({ close, applyWorldManifest: apply, readAuthoredEntityKeys });
	expect(await running).toBe(1); expect(apply).not.toHaveBeenCalled(); expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
});

it.each([true, false])("preparation captures diagnostics without spawning and preserves ok=%s record/exit", async ok => {
	const finish = deferred<void>(), started = deferred<void>(), io = collect();
	const ports: AuthoringPreparationPorts = { available: () => true, async generate(_signal, diagnostic) {
		diagnostic({ stream: "stdout", message: "Generated" }); diagnostic({ stream: "stderr", message: "Reviewed" }); started.resolve(); await finish.promise; return ok;
	} };
	const running = runCli(["--format", "json", "authoring", "prepare"], io.io, undefined, undefined, { authoringPreparation: ports });
	await started.promise; expect(io.err).toEqual(["Generated", "Reviewed"]); expect(io.out).toEqual([]); finish.resolve();
	expect(await running).toBe(ok ? 0 : 1);
	expect(io.out.map(line => JSON.parse(line))).toEqual([{ kind: "authoring_step", phase: "generate", command: ["node", "scripts/generate-authoring-corpus.ts", "--prepare"], ok }]);
	const result = await prepareAuthoring(ports, context.signal); expect(result.diagnostics).toEqual([{ stream: "stdout", message: "Generated" }, { stream: "stderr", message: "Reviewed" }]);
	if (!ok) await expect(createPreparationOperations({ authoring: ports, skillPath: () => "/skill" }).authoring.run({}, context)).rejects.toMatchObject({ reason: "process", cause: result });
});

it("skill metadata stays anchored to the installed package outside source cwd", async () => {
	const io = collect(), host = createMemoryOperationHost({ cwd: "/outside-source" });
	expect(await runCli(["--format", "json", "skill", "path"], io.io, undefined, undefined, { host })).toBe(0);
	expect(JSON.parse(io.out[0]!)).toEqual({ kind: "skill_path", path: fileURLToPath(new URL("../../skill/SKILL.md", import.meta.url)) });
});

it("pre-aborted preparation/seed calls perform no effects", async () => {
	const controller = new AbortController(); controller.abort(); const ports = { available: vi.fn(), generate: vi.fn() }, source = services();
	await expect(prepareAuthoring(ports, controller.signal)).rejects.toBeInstanceOf(OperationError);
	await expect(createSeedOperations(source).dryRun.run({ roots: ["a"], tolerateApplied: false }, { ...context, signal: controller.signal })).rejects.toMatchObject({ reason: "aborted" });
	expect(ports.available).not.toHaveBeenCalled(); expect(ports.generate).not.toHaveBeenCalled(); expect(source.flatten).not.toHaveBeenCalled();
});


it.each(["human", "jsonl", "toon"] as const)("keeps durable partial/already-applied records and hints in %s", async format => {
	const actual = collect(), expected = collect(), sink = createRecordIo(expected.io, format);
	const target: SeedTarget = { close: vi.fn(), readAuthoredEntityKeys, applyWorldManifest: vi.fn().mockResolvedValueOnce({ ok: true, alreadyApplied: true }).mockResolvedValueOnce({ ok: false, detail: "refused" }) };
	sink.rejected?.("seed_refused", "A seed root was refused.");
	sink.record({ kind: "seed_root", root: "a", includes: 0, bytes: 1, sha256: "hash-a", status: "already_applied" });
	sink.record({ kind: "seed_root", root: "b", includes: 0, bytes: 1, sha256: "hash-b", status: "failed", detail: "refused" });
	sink.record({ kind: "seed_result", ok: false, db: "test", roots: 2, applied: 0, already_applied: 1 });
	sink.hint("Next:\n  sk validate <root> --bundle --dep <dependency>... — check the refused root offline\n  sk seed <roots...> --tolerate-applied — rerun after a fix; sealed roots are skipped");
	expect(await runCli(["--format", format, "seed", "a", "b", "--tolerate-applied"], actual.io, undefined, undefined, { seedServices: services(), connectSeed: async () => target })).toBe(2);
	expect(actual.out).toEqual(expected.out);
	expect(actual.err).toEqual(["Seed root a: already_applied", "Seed root b: failed — refused", ...expected.err]);
	if (format === "human") expect(actual.out[0]).toBe("Refused: seed_refused: A seed root was refused.");
	expect(target.close).toHaveBeenCalledOnce();
});

it.each(["apply", "close"] as const)("CLI %s failure after writes returns 1 with an explicit partial-write message", async phase => {
	const io = collect(), close = vi.fn(async () => { if (phase === "close") throw new Error("close failed"); });
	expect(await runCli(["--format", "json", "seed", "a", "b"], io.io, undefined, undefined, { seedServices: services(), connectSeed: async () => ({ close, readAuthoredEntityKeys,
		async applyWorldManifest(toml) { if (phase === "apply" && toml === tomlOf("b")) throw new Error("transport failed"); return { ok: true }; },
	}) })).toBe(1);
	expect(JSON.parse(io.out[0]!)).toMatchObject({ kind: "error", scope: "infra", message: expect.stringContaining(`failed after ${phase === "apply" ? 1 : 2} of 2 roots applied`) });
	expect(io.err.join("\n")).toContain("Seed root a: applied"); expect(close).toHaveBeenCalledOnce();
});


it("retains write diagnostics if cancellation lands between domain cleanup and runner settlement", async () => {
	const events = interrupts(), io = collect();
	const close = vi.fn(() => {
		const done = Promise.resolve();
		void done.then(() => queueMicrotask(() => events.fire()));
		return done;
	});
	expect(await runCli(["--format", "json", "seed", "a"], io.io, undefined, undefined, { seedServices: services(), invocation: { interrupts: events },
		connectSeed: async () => ({ close, readAuthoredEntityKeys, applyWorldManifest: async () => ({ ok: true }) }) })).toBe(1);
	expect(JSON.parse(io.out[0]!)).toMatchObject({ message: expect.stringContaining("cancelled after 1 of 1 roots applied: a") });
	expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
});
