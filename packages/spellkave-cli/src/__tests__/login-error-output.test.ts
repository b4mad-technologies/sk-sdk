import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLoginOperations } from "@spellkave/host/node";
import { createNodeOperationHost, projectOperationCli, runOperationCli } from "@spellkave/cli-plugin";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { authorizeOidc } from "@spellkave/world-client/oidc";
import { createRecordIo } from "../output.ts";
import { collect } from "./helpers.ts";

// Fake authorization only; the real login install and OIDC validation still run.
vi.mock("@spellkave/world-client/oidc", async importOriginal => ({
	...await importOriginal<typeof import("@spellkave/world-client/oidc")>(), authorizeOidc: vi.fn(),
}));
const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
	vi.restoreAllMocks();
});

it.each(["human", "json"] as const)("prints a wrong-audience login failure once in %s mode", async format => {
	const root = mkdtempSync(join(tmpdir(), "login-error-output-")); roots.push(root);
	const issuer = "https://issuer.example", audience = "https://world.example";
	const access_token = `e30.${Buffer.from(JSON.stringify({ iss: issuer, sub: "person", aud: "https://wrong.example", exp: 2_000_000_000 })).toString("base64url")}.signature`;
	vi.mocked(authorizeOidc).mockImplementation(async (_settings, ports) => ports.persistResponse!({ access_token, refresh_token: "private-refresh" }));
	const collected = collect(), out = createRecordIo(collected.io, format);
	const status = await runOperationCli(createLoginOperations({ notice() {} }).login,
		{ profile: "default", issuer, client_id: "public-client", audience }, {
			out, host: createNodeOperationHost({ SPELLKAVE_HOME: root }, root), config: {},
			resolveConnection() { throw new Error("No world required"); },
		});
	const message = 'OIDC login response validation failed (audience_mismatch: the access token audience does not match the configured audience; token audience https://wrong.example, expected https://world.example); previous login kept. Retry sk login.';
	expect(status).toBe(1);
	if (format === "human") {
		expect(collected.out).toEqual([]);
		expect(collected.err).toEqual([`Error: ${message}`]);
	} else {
		expect(collected.err).toEqual([]);
		expect(collected.out).toHaveLength(1);
		expect(JSON.parse(collected.out[0]!)).toEqual({ kind: "error", scope: "usage", command: "login", message, reason: "configuration" });
	}
	expect([...collected.out, ...collected.err].join("\n").match(/OIDC login response validation failed/g)).toHaveLength(1);
});

it.each(["configuration", "connection", "filesystem"] as const)("prints shared %s errors once and keeps recovery guidance", async reason => {
	const collected = collect(), out = createRecordIo(collected.io, "human");
	expect(await projectOperationCli({ name: "probe" }, { out }, Promise.reject(new OperationError(reason, "Cannot continue")))).toBe(1);
	expect(collected.err).toEqual(["Error: Cannot continue"]);
	expect(collected.out.join("\n")).not.toContain("Cannot continue");
	if (reason === "connection") expect(collected.out.join("\n")).toContain("sk world status <name>");
	else expect(collected.out).toEqual([]);
});
