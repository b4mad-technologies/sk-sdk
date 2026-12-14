import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "@spellkave/world-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../cli";
import { connectSeedTarget } from "../seed";
import { collect } from "./helpers";

vi.mock("@spellkave/world-client", async (original) => ({
	...(await original<typeof import("@spellkave/world-client")>()), connect: vi.fn(),
}));
let home: string;
beforeEach(() => {
	vi.clearAllMocks();
	home = mkdtempSync(join(tmpdir(), "sk-explicit-auth-"));
	vi.stubEnv("HOME", home);
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPACETIME_CONFIG_PATH", join(home, "absent.toml"));
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", "");
	vi.stubEnv("SPELLKAVE_URL", "http://auth-test.invalid");
	vi.stubEnv("SPELLKAVE_DB", "test-world");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

describe("production AUTHOR/seed authentication boundary", () => {
	it("refuses an AUTHOR read before SDK connect when no explicit credential was resolved", async () => {
		const captured = collect();
		expect(await runCli(["--live", "apply_manifest_delta", "--toml", "irrelevant"], captured.io)).not.toBe(0);
		expect(captured.err.join("\n")).toContain("explicit authenticated world credential");
		expect(captured.out).toEqual([]);
		expect(connect).not.toHaveBeenCalled();
	});
	it("refuses a seed connection without credentials or with an expired bearer", async () => {
		await expect(connectSeedTarget({ url: "http://auth-test.invalid", db: "world" })).rejects.toThrow("explicit authenticated world credential");
		const expired = `e30.${Buffer.from('{"exp":1}').toString("base64url")}.signature`;
		await expect(connectSeedTarget({ url: "http://auth-test.invalid", db: "world", token: expired })).rejects.toThrow("future exp");
		expect(connect).not.toHaveBeenCalled();
	});
});
