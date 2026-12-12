import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ env: {} as NodeJS.ProcessEnv, refresh: vi.fn(), now: () => 1_000_000 }));
vi.mock("../update-notice.ts", async importOriginal => {
	const actual = await importOriginal<typeof import("../update-notice.ts")>();
	return { ...actual, showUpdateNotice: (options: import("../update-notice.ts").UpdateNoticeOptions) => actual.showUpdateNotice({ ...options, ...harness, version: () => "0.3.0" }) };
});
import { createProcessIo, runCli } from "../cli.ts";
import { PassThrough } from "node:stream";

const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); vi.clearAllMocks(); });
function fixture() {
	const root = mkdtempSync(join(tmpdir(), "sk-update-cli-")); roots.push(root);
	harness.env = { SPELLKAVE_HOME: root };
	mkdirSync(join(root, "state"));
	writeFileSync(join(root, "state", "cli-update.json"), JSON.stringify({ lastCheck: harness.now(), latest: "0.4.0" }));
	let stdoutText = "", stderrText = "";
	const stdout = new PassThrough(), stderr = Object.assign(new PassThrough(), { isTTY: true });
	stdout.on("data", data => { stdoutText += data; }); stderr.on("data", data => { stderrText += data; });
	return { io: createProcessIo(stdout, stderr), stdout: () => stdoutText, stderr: () => stderrText };
}

it("prints cached advice only on stderr without changing stdout or exit status", async () => {
	const f = fixture();
	const baseline: string[] = [];
	const extras = { plugins: { entries: [], load: vi.fn() } };
	expect(await runCli(["version"], { out: line => baseline.push(line), err: vi.fn() }, undefined, undefined, extras)).toBe(0);
	expect(await runCli(["version"], f.io, undefined, undefined, extras)).toBe(0);
	expect(f.stdout()).toBe(baseline.join("\n") + "\n");
	expect(f.stderr().split("\n")).toEqual([expect.stringContaining("sk 0.4.0 is available"), ""]);
	expect(harness.refresh).not.toHaveBeenCalled();
});

it.each(["json", "jsonl", "toon"])("keeps --format %s quiet even on terminal stderr", async format => {
	const f = fixture();
	expect(await runCli(["version", "--format", format], f.io, undefined, undefined, { plugins: { entries: [], load: vi.fn() } })).toBe(0);
	expect(f.stderr()).toBe(""); expect(f.stdout()).not.toContain("is available"); expect(harness.refresh).not.toHaveBeenCalled();
});
