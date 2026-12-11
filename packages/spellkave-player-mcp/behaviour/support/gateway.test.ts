// keep-file(K2): force gateway startup bind races and verify bounded, selective retries and cleanup.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";

import { startGateway } from "./gateway.ts";

vi.mock("node:child_process", async (importOriginal) => {
	const original = await importOriginal<typeof import("node:child_process")>();
	return { ...original, spawn: vi.fn(original.spawn) };
});

const { spawn: realSpawn } = await vi.importActual<typeof import("node:child_process")>("node:child_process");
const spawnMock = vi.mocked(spawn);
// Occupy the selected port just before the gateway would bind it, producing
// Node's real listen EADDRINUSE diagnostic rather than a fabricated error.
const collision = `
const { createServer } = require('node:net');
const port = Number(process.env.SPELLKAVE_MCP_LISTEN_PORT);
createServer().listen(port, '127.0.0.1', () => {
  createServer().listen(port, '127.0.0.1');
});
`;
const ready = `
process.stderr.write('spellkave-player-mcp: ready\\n');
setInterval(() => {}, 1000);
`;

afterEach(() => spawnMock.mockReset());

it("retries a lost listen race with a fresh port and cleans failed attempts", async () => {
	spawnMock
		.mockImplementationOnce((_command, _args, options) => realSpawn(process.execPath, ["-e", collision], options))
		.mockImplementationOnce((_command, _args, options) => realSpawn(process.execPath, ["-e", ready], options));
	const gateway = await startGateway("http://issuer.invalid");
	try {
		expect(spawnMock).toHaveBeenCalledTimes(2);
		const failedEnv = spawnMock.mock.calls[0]?.[2]?.env;
		expect(gateway.origin).toBe(`http://127.0.0.1:${gateway.env.SPELLKAVE_MCP_LISTEN_PORT}`);
		expect(gateway.dir).not.toBe(failedEnv?.HOME);
		expect(existsSync(String(failedEnv?.HOME))).toBe(false);
	} finally {
		await gateway.stop();
	}
	expect(existsSync(gateway.dir)).toBe(false);
});

it("bounds retries when every listen attempt collides", async () => {
	spawnMock.mockImplementation((_command, _args, options) => realSpawn(process.execPath, ["-e", collision], options));
	await expect(startGateway("http://issuer.invalid")).rejects.toThrow(/listen EADDRINUSE/);
	expect(spawnMock).toHaveBeenCalledTimes(5);
	for (const call of spawnMock.mock.calls) expect(existsSync(String(call[2]?.env?.HOME))).toBe(false);
});

it("fails immediately on other startup errors", async () => {
	spawnMock.mockImplementation((_command, _args, options) => realSpawn(process.execPath, ["-e", "throw new Error('bad config')"], options));
	await expect(startGateway("http://issuer.invalid")).rejects.toThrow(/bad config/);
	expect(spawnMock).toHaveBeenCalledTimes(1);
	expect(existsSync(String(spawnMock.mock.calls[0]?.[2]?.env?.HOME))).toBe(false);
});
