import { afterEach, expect, it, vi } from "vitest";
import { PassThrough } from "node:stream";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readLoginSeed } from "../login-seed.ts";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
it("times out incomplete stdin after 30 seconds and removes listeners", async () => {
	vi.useFakeTimers(); const input = new PassThrough();
	vi.spyOn(process, "stdin", "get").mockReturnValue(input as unknown as typeof process.stdin);
	const pending = expect(readLoginSeed("-", new AbortController().signal, [])).rejects.toThrow("Seed stdin timed out after 30 seconds");
	input.write('{"issuer":'); await vi.advanceTimersByTimeAsync(30_000); await pending;
	expect(input.listenerCount("data")).toBe(0); expect(input.listenerCount("end")).toBe(0); expect(vi.getTimerCount()).toBe(0); input.destroy();
});
it.skipIf(process.platform === "win32")("refuses a FIFO with no writer without blocking open", () => {
	const root = mkdtempSync(join(tmpdir(), "seed-fifo-")), path = join(root, "seed.pipe");
	try {
		execFileSync("mkfifo", ["-m", "600", path]);
		const module = fileURLToPath(new URL("../login-seed.ts", import.meta.url));
		const script = `const {readLoginSeed}=await import(process.argv[1]);try{await readLoginSeed(process.argv[2],new AbortController().signal,[]);process.exitCode=2;}catch(e){if(!e.message.includes('regular file'))process.exitCode=3;}`;
		const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, module, path], { encoding: "utf8", timeout: 10_000 });
		expect(result.error).toBeUndefined(); expect(result.status, result.stderr).toBe(0);
	} finally { rmSync(root, { recursive: true, force: true }); }
});
