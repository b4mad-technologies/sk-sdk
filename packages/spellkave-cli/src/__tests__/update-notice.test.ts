import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installedCliVersion, launchUpdateRefresh, showUpdateNotice } from "../update-notice.ts";
import { newerVersion, readUpdateCache, refreshUpdateCache, UPDATE_INTERVAL_MS, UPDATE_TIMEOUT_MS, withUpdateCacheLock } from "../update-check.ts";
import { execFileSync, spawn } from "node:child_process";

vi.mock("node:child_process", async importOriginal => ({ ...await importOriginal<typeof import("node:child_process")>(), spawn: vi.fn() }));
const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); vi.useRealTimers(); vi.clearAllMocks(); });
function fixture() {
	const root = mkdtempSync(join(tmpdir(), "sk-update-")); roots.push(root);
	let time = UPDATE_INTERVAL_MS * 10;
	const err = vi.fn(), refresh = vi.fn();
	const options = { env: { SPELLKAVE_HOME: root }, format: "text", stderrIsTTY: true, err, now: () => time, version: () => "0.3.0", refresh };
	const path = join(root, "state", "cli-update.json");
	return { root, path, err, refresh, options, advance: (ms: number) => { time += ms; }, run: () => showUpdateNotice(options) };
}

describe("installed CLI update notices", () => {
	it("refreshes once per day, uses results on the next run and writes only stderr once daily", async () => {
		const f = fixture();
		f.run(); expect(f.refresh).toHaveBeenCalledTimes(1); expect(f.err).not.toHaveBeenCalled();
		const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ version: "0.4.0" })));
		await refreshUpdateCache(f.path, "https://registry.example/", fetcher);
		expect(fetcher.mock.calls[0]?.[0]).toBe("https://registry.example/@spellkave%2fcli/latest");
		f.run(); expect(f.err).toHaveBeenCalledExactlyOnceWith("sk 0.4.0 is available (you have 0.3.0): update your project dependency or tool manager; or run npx @spellkave/cli@latest");
		f.run(); f.advance(UPDATE_INTERVAL_MS - 1); f.run();
		expect(f.refresh).toHaveBeenCalledTimes(1); expect(f.err).toHaveBeenCalledTimes(1);
		f.advance(1); f.run(); expect(f.refresh).toHaveBeenCalledTimes(2); expect(f.err).toHaveBeenCalledTimes(2);
	});
	it.each(["0.2.9", "0.3.0", "0.4.0-beta.1", "garbage", "0.4.0\nInjected"])("does not advertise %s", async version => {
		const f = fixture(); f.run();
		await refreshUpdateCache(f.path, "https://registry.example", async () => new Response(JSON.stringify({ version })));
		f.run(); expect(f.err).not.toHaveBeenCalled();
	});
	it.each([
		{ env: { SPELLKAVE_NO_UPDATE_CHECK: "1" } }, { env: { CI: "" } }, { env: { CI: "true" } },
		{ format: "json" }, { format: "jsonl" }, { format: "toon" }, { stderrIsTTY: false }, { version: () => undefined },
	])("disables all I/O for %j", override => {
		const f = fixture(); showUpdateNotice({ ...f.options, ...override, env: { ...f.options.env, ...override.env } });
		expect(f.refresh).not.toHaveBeenCalled(); expect(f.err).not.toHaveBeenCalled(); expect(readUpdateCache(f.path)).toBeUndefined();
	});
	it("uses XDG state and cheap npm registry environment overrides", () => {
		const f = fixture();
		showUpdateNotice({ ...f.options, env: { XDG_STATE_HOME: f.root, npm_config_registry: "https://registry.example" } });
		expect(f.refresh).toHaveBeenCalledWith(join(f.root, "spellkave", "cli-update.json"), "https://registry.example");
	});
	it("silently times out and does not retry failed attempts within a day", async () => {
		vi.useFakeTimers(); const f = fixture(); f.run();
		const fetcher: typeof fetch = vi.fn((_url, init) => new Promise<Response>((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(new Error("timeout")))));
		const task = refreshUpdateCache(f.path, "https://registry.example", fetcher);
		await vi.advanceTimersByTimeAsync(UPDATE_TIMEOUT_MS); await task;
		f.run(); expect(f.refresh).toHaveBeenCalledTimes(1); expect(f.err).not.toHaveBeenCalled();
		expect(readUpdateCache(f.path)?.latest).toBeNull();
	});
	it.each(["network", "status", "json"])("silently preserves cached versions after %s errors", async failure => {
		const f = fixture(); f.run();
		writeFileSync(f.path, JSON.stringify({ lastCheck: 1, latest: "0.4.0" }));
		await refreshUpdateCache(f.path, "https://registry.example", async () => {
			if (failure === "network") throw new Error("offline");
			return new Response("broken", { status: failure === "status" ? 503 : 200 });
		});
		expect(readUpdateCache(f.path)?.latest).toBe("0.4.0");
	});
	it("recovers corrupt caches and tolerates unwritable state", () => {
		const f = fixture(); f.run(); writeFileSync(f.path, "broken"); f.run();
		expect(f.refresh).toHaveBeenCalledTimes(2);
		writeFileSync(join(f.root, "file"), "");
		expect(() => showUpdateNotice({ ...f.options, env: { SPELLKAVE_HOME: join(f.root, "file") } })).not.toThrow();
	});
	it("skips overlapping cache claims without waiting", () => {
		const f = fixture();
		withUpdateCacheLock(f.path, () => f.run());
		expect(f.refresh).not.toHaveBeenCalled();
		f.run(); expect(f.refresh).toHaveBeenCalledOnce();
	});

	it("recognizes checkout manifests independently of the caller's directory", () => {
		const f = fixture(); const source = join(f.root, "package.json");
		writeFileSync(source, JSON.stringify({ name: "@spellkave/cli", version: "0.3.0", private: true }));
		expect(installedCliVersion(source)).toBeUndefined(); expect(installedCliVersion()).toBeUndefined();
		writeFileSync(source, JSON.stringify({ name: "@spellkave/cli", version: "0.3.0" }));
		expect(installedCliVersion(source)).toBe("0.3.0");
	});
	it("detaches the refresh process without inheriting command streams", () => {
		const child = { on: vi.fn(), unref: vi.fn() }; vi.mocked(spawn).mockReturnValue(child as never);
		launchUpdateRefresh("/cache/cli-update.json", "https://registry.example");
		expect(spawn).toHaveBeenCalledWith(process.execPath, expect.arrayContaining(["--input-type=module", "--eval", expect.stringContaining("process.exit(0)")]), { detached: true, stdio: "ignore", windowsHide: true });
		expect(child.unref).toHaveBeenCalledOnce(); expect(child.on).toHaveBeenCalledWith("error", expect.any(Function));
	});
	it("executes the detached script offline and saves a result after the launcher returns", () => {
		const f = fixture(); f.run();
		vi.mocked(spawn).mockReturnValue({ on: vi.fn(), unref: vi.fn() } as never);
		launchUpdateRefresh(f.path, "https://registry.example");
		const source = vi.mocked(spawn).mock.calls[0]![1]![2]!;
		const result = execFileSync(process.execPath, ["--input-type=module", "--eval",
			`globalThis.fetch = async () => new Response(JSON.stringify({version: "0.4.0"}));\n${source}`], { timeout: 5000, encoding: "utf8" });
		expect(result).toBe(""); expect(readUpdateCache(f.path)?.latest).toBe("0.4.0");
	});

	it.each([["0.10.0", "0.9.9", true], ["1.0.0", "0.99.99", true], ["1.0.0+build", "1.0.0", false], ["1.0.0", "1.0.0-beta", false]])("compares stable versions %s and %s", (a, b, expected) => expect(newerVersion(a, b)).toBe(expected));
});
