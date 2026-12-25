// `sk --live`, `sk get` and the other author commands must reach the world
// the author meant. The order is: `--profile`, then the environment, then
// this worktree's current context (`sk config use-context`), else a usage
// error that names every fix. These tests check that order, the warnings on
// stderr when one source overrides another, and the `sk config` context
// verbs. Each case writes real profile TOML in its own SPELLKAVE_HOME; no node.
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localNodeProfileName } from "@spellkave/world-client";
import * as sdkNode from "@spellkave/world-client/node";
import {
	resolveCliPaths,
	writeCurrentContext,
	writeLastUsedProfile,
} from "@spellkave/world-client/node";
import type { AuthorTarget } from "@spellkave/author-tools";

import type { OwnerInstanceRead } from "@spellkave/world-model/instance-read";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ConnectLive, EXIT_OK, EXIT_USAGE, resolveLiveConnection, runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

const ENV_KEYS = [
	"HOME",
	"SPELLKAVE_HOME",
	"XDG_CONFIG_HOME",
	"SPELLKAVE_URL",
	"SPELLKAVE_DB",
	"SPELLKAVE_CONNECT_TOKEN",
	"SPACETIME_CONFIG_PATH",
	"SPACETIME_DATA_DIR",
	"SPACETIME_PORT",
	"SK_TEST_TOKEN",
] as const;

function writeProfile(
	home: string,
	name: string,
	opts: { url: string; db: string; credential?: string },
): void {
	const dir = join(home, "config", "profiles");
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, `${name}.toml`),
		`[connection]\nurl = "${opts.url}"\ndb = "${opts.db}"\n\n[identity]\nrole = "author"\nin_world_self = "0"\n` +
			(opts.credential === undefined ? "" : `credential = ${opts.credential}\n`) + "\n[defaults]\n",
		"utf8",
	);
}

function fakeTarget(): AuthorTarget {
	return {
		kind: "live",
		resolveRef: () => false,
		lookup: () => [],
		applyBatch: async () => ({ ok: true }),
	};
}

describe("author-path connection ladder", () => {
	const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
	let home: string;

	beforeEach(() => {
		home = mkdtempSync(join(tmpdir(), "sk-ctx-home-"));
		for (const k of ENV_KEYS) delete process.env[k];
		process.env.HOME = home;
		process.env.SPELLKAVE_HOME = home;
		process.env.SK_TEST_TOKEN = "t-staging";
		writeProfile(home, "staging", {
			url: "https://staging.example",
			db: "stage-db",
			credential: '{ kind = "env_var", name = "SK_TEST_TOKEN" }',
		});
		writeProfile(home, "kira", {
			url: "https://kira.example",
			db: "kira-db",
			credential: '{ kind = "env_var", name = "SK_TEST_TOKEN" }',
		});
	});

	afterEach(() => {
		rmSync(home, { recursive: true, force: true });
		for (const k of ENV_KEYS) {
			const v = saved[k];
			if (v === undefined) delete process.env[k];
			else process.env[k] = v;
		}
	});

	it("uses the current context when nothing else is set", () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		const r = resolveLiveConnection(undefined);
		expect(r).toMatchObject({
			url: "https://staging.example",
			db: "stage-db",
			source: "context",
			profile: "staging",
			token: "t-staging",
		});
	});

	it("lets the environment win and records the overridden context", () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		process.env.SPELLKAVE_URL = "http://127.0.0.1:7649";
		const r = resolveLiveConnection(undefined);
		expect(r.source).toBe("environment");
		expect(r.url).toBe("http://127.0.0.1:7649");
		expect(r.overriddenContext).toEqual({
			name: "staging",
			url: "https://staging.example",
			db: "stage-db",
		});
	});

	it("reports no override when environment and context name the same world", () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		process.env.SPELLKAVE_URL = "https://staging.example";
		process.env.SPELLKAVE_DB = "stage-db";
		expect(resolveLiveConnection(undefined).overriddenContext).toBeUndefined();
	});

	it("lets an explicit --profile beat the environment without an override record", () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		process.env.SPELLKAVE_URL = "http://127.0.0.1:7649";
		const r = resolveLiveConnection("kira");
		expect(r).toMatchObject({ url: "https://kira.example", source: "flag", profile: "kira" });
		expect(r.overriddenContext).toBeUndefined();
	});

	it("never consults the last-used profile", () => {
		writeLastUsedProfile(resolveCliPaths(), "kira");
		expect(() => resolveLiveConnection(undefined)).toThrow(/sk config use-context/);
	});

	it("names every remedy when nothing resolves", () => {
		expect(() => resolveLiveConnection(undefined)).toThrow(
			/--profile.*use-context.*SPELLKAVE_URL/s,
		);
	});

	it("gives generic profile guidance when PLAYER has no connection", async () => {
		const captured = collect();
		expect(await runCli(["--format", "json", "scene"], captured.io)).toBe(EXIT_USAGE);
		const output = [...captured.out, ...captured.err].join("\n");
		expect(output).toContain("--profile <name>");
		expect(output).not.toMatch(/sk dev|spacetime-start|node-env/);
	});

	it("reports a dangling context as an error naming the remedy", () => {
		writeCurrentContext(resolveCliPaths(), "ghost");
		expect(() => resolveLiveConnection(undefined)).toThrow(/'ghost'.*sk config use-context/s);
	});

	it("tolerates a dangling context behind the environment, but records it", () => {
		writeCurrentContext(resolveCliPaths(), "ghost");
		process.env.SPELLKAVE_URL = "http://127.0.0.1:7649";
		expect(resolveLiveConnection(undefined)).toMatchObject({
			source: "environment",
			danglingContext: "ghost",
		});
	});

	describe("standard named profile credentials", () => {
		function fileProfile(name = "managed-world", path = join(home, "author-token")) {
			writeProfile(home, name, {
				url: "http://127.0.0.1:7649", db: "managed-db",
				credential: `{ kind = "file", path = ${JSON.stringify(path)} }`,
			});
			return name;
		}

		it("reads a standard profile's file credential for AUTHOR and PLAYER without node discovery", async () => {
			const path = join(home, "author-token");
			writeFileSync(path, "t-profile\n", { mode: 0o600 });
			const name = fileProfile();
			process.env.SPELLKAVE_CONNECT_TOKEN = "t-unrelated-env";
			process.env.SPACETIME_PORT = "not-a-port";
			process.env.SPACETIME_DATA_DIR = join(home, "nonexistent-node");
			const login = vi.spyOn(sdkNode, "resolveSpacetimeLoginToken");
			try {
				const cwd = vi.spyOn(process, "cwd").mockImplementation(() => { throw new Error("profile resolution must not probe the worktree"); });
				try {
					expect(resolveLiveConnection(name)).toMatchObject({
						url: "http://127.0.0.1:7649", db: "managed-db", token: "t-profile",
					});
				} finally { cwd.mockRestore(); }
				writeCurrentContext(resolveCliPaths(), name);
				expect(resolveLiveConnection(undefined).token === "t-profile").toBe(true);
				let attached = false;
				let token: string | undefined;
				const captured = collect();
				await runCli(["--format", "json", "--profile", name, "--actor", "5", "scene"], captured.io, undefined, async (_binding, options) => {
					attached = true;
					token = options?.token;
					throw new Error("injected stop before daemon transport");
				});
				expect(attached).toBe(true);
				expect(token === "t-profile").toBe(true);
				expect([...captured.out, ...captured.err].join("\n").includes("t-profile")).toBe(false);
				expect(login).not.toHaveBeenCalled();
			} finally { login.mockRestore(); }
		});

		it("reads the same profile contract from the standard XDG config directory", () => {
			writeFileSync(join(home, "author-token"), "t-xdg\n", { mode: 0o600 });
			const name = fileProfile();
			delete process.env.SPELLKAVE_HOME;
			// home/config/profiles becomes XDG_CONFIG_HOME/spellkave/profiles.
			const xdg = join(home, "xdg");
			mkdirSync(join(xdg, "spellkave"), { recursive: true });
			renameSync(join(home, "config", "profiles"), join(xdg, "spellkave", "profiles"));
			process.env.XDG_CONFIG_HOME = xdg;
			expect(resolveLiveConnection(name).token === "t-xdg").toBe(true);
		});

		it.each(["missing", "empty"])("does not replace a %s explicit credential with environment, login or node credentials", state => {
			const path = join(home, "author-token");
			if (state === "empty") writeFileSync(path, "\n", { mode: 0o600 });
			const name = fileProfile(undefined, path);
			process.env.SPELLKAVE_CONNECT_TOKEN = "t-unrelated-env";
			const config = join(home, "cli.toml");
			writeFileSync(config, 'spacetimedb_token = "t-unrelated-publisher"\n');
			process.env.SPACETIME_CONFIG_PATH = config;
			process.env.SPACETIME_DATA_DIR = home;
			const login = vi.spyOn(sdkNode, "resolveSpacetimeLoginToken").mockReturnValue("t-unrelated-login");
			try {
				expect(() => resolveLiveConnection(name)).toThrow(/credential file.*(unreadable|empty)/);
				expect(login).not.toHaveBeenCalled();
			} finally { login.mockRestore(); }
		});

		it("does not borrow another profile's credential when a profile reference is wrong", () => {
			writeFileSync(join(home, "other-token"), "t-other\n", { mode: 0o600 });
			fileProfile("other", join(home, "other-token"));
			fileProfile("selected", join(home, "wrong-token"));
			expect(() => resolveLiveConnection("selected")).toThrow(/credential file.*unreadable/);
		});

		it("gives legacy local profile names the ordinary login rule, never node discovery or environment tokens", () => {
			const name = localNodeProfileName(join(home, "worktree"));
			writeProfile(home, name, { url: "http://127.0.0.1:7649", db: "managed-db" });
			writeFileSync(join(home, "cli.toml"), 'spacetimedb_token = "t-node"\n');
			process.env.SPACETIME_DATA_DIR = home;
			process.env.SPACETIME_CONFIG_PATH = join(home, "cli.toml");
			process.env.SPELLKAVE_CONNECT_TOKEN = "t-env";
			const login = vi.spyOn(sdkNode, "resolveSpacetimeLoginToken").mockReturnValue("t-login");
			try {
				expect(resolveLiveConnection(name).token === "t-login").toBe(true);
				expect(login).toHaveBeenCalledOnce();
			} finally { login.mockRestore(); }
		});
	});

	describe("stderr announcements through sk --live", () => {
		const connectLive: ConnectLive = async () => ({
			target: fakeTarget(),
			readsAsPublisher: true,
			connectedIdentity: "publisher",
			close: () => {},
		});
		const toml = 'schema_version = "1.0.0"\n';

		it("warns exactly once when the environment overrides the context", async () => {
			writeCurrentContext(resolveCliPaths(), "staging");
			process.env.SPELLKAVE_URL = "http://127.0.0.1:7649";
			const io = collect();
			const code = await runCli(
				["--format", "json", "--live", "apply_manifest_delta", "--toml", toml],
				io.io,
				connectLive,
			);
			expect(code).toBe(EXIT_OK);
			const warnings = io.err.filter((l) => l.includes("environment wins over context"));
			expect(warnings).toHaveLength(1);
			expect(warnings[0]).toContain("staging");
			expect(warnings[0]).toContain("https://staging.example");
			expect(warnings[0]).toContain("http://127.0.0.1:7649");
		});

		it("announces the context it uses", async () => {
			writeCurrentContext(resolveCliPaths(), "staging");
			const io = collect();
			const code = await runCli(
				["--format", "json", "--live", "apply_manifest_delta", "--toml", toml],
				io.io,
				connectLive,
			);
			expect(code).toBe(EXIT_OK);
			expect(io.err).toContain("sk: using context 'staging' (--live)");
		});

		it("exits with a usage error when nothing resolves", async () => {
			const io = collect();
			const code = await runCli(
				["--format", "json", "--live", "apply_manifest_delta", "--toml", toml],
				io.io,
				connectLive,
			);
			expect(code).toBe(EXIT_USAGE);
		});
	});

	describe("sk get without --live", () => {
		const port: OwnerInstanceRead = {
			get: () => ({
				ok: true,
				kind: "entities",
				tick: "1",
				labels: ["authored_entities_only"],
				rows: [],
				match_count: 0,
				left_out: 0,
			}),
			describe: () => {
				throw new Error("describe must not run");
			},
		};
		const connectLive: ConnectLive = async () => ({
			target: fakeTarget(),
			readInstance: port,
			readsAsPublisher: true,
			connectedIdentity: "publisher",
			close: () => {},
		});

		it("uses the current context and does not require --live", async () => {
			writeCurrentContext(resolveCliPaths(), "staging");
			const io = collect();
			const code = await runCli(["--format", "jsonl", "get", "entities"], io.io, connectLive);
			expect(code).toBe(EXIT_OK);
			expect(io.err).toContain("sk: using context 'staging' (get)");
		});

		it("exits usage when no context or env resolves", async () => {
			const io = collect();
			const code = await runCli(["--format", "jsonl", "get", "entities"], io.io, connectLive);
			expect(code).toBe(EXIT_USAGE);
		});
	});
});

describe("sk config context verbs", () => {
	const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
	let home: string;

	function parse(lines: string[]): Record<string, unknown> {
		expect(lines).toHaveLength(1);
		return JSON.parse(lines[0] as string) as Record<string, unknown>;
	}

	beforeEach(() => {
		home = mkdtempSync(join(tmpdir(), "sk-ctx-verbs-"));
		for (const k of ENV_KEYS) delete process.env[k];
		process.env.HOME = home;
		process.env.SPELLKAVE_HOME = home;
		process.env.SK_TEST_TOKEN = "t";
		const cred = '{ kind = "env_var", name = "SK_TEST_TOKEN" }';
		writeProfile(home, "staging", {
			url: "https://staging.example",
			db: "stage-db",
			credential: cred,
		});
		writeProfile(home, "kira", { url: "https://kira.example", db: "kira-db", credential: cred });
	});

	afterEach(() => {
		rmSync(home, { recursive: true, force: true });
		for (const k of ENV_KEYS) {
			const v = saved[k];
			if (v === undefined) delete process.env[k];
			else process.env[k] = v;
		}
	});

	it("get-contexts lists profiles with URL and database and marks the current one", async () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		const io = collect();
		expect(await runCli(["--format", "json", "config", "get-contexts"], io.io)).toBe(EXIT_OK);
		expect(parse(io.out)).toEqual({
			kind: "config_contexts",
			current: "staging",
			contexts: [
				{ name: "kira", current: false, url: "https://kira.example", db: "kira-db" },
				{ name: "staging", current: true, url: "https://staging.example", db: "stage-db" },
			],
		});
	});

	it("use-context selects an existing profile", async () => {
		const io = collect();
		expect(await runCli(["--format", "json", "config", "use-context", "kira"], io.io)).toBe(EXIT_OK);
		expect(parse(io.out)).toMatchObject({ kind: "config_context_change", context: "kira" });
		const current = collect();
		await runCli(["--format", "json", "config", "current-context"], current.io);
		expect(parse(current.out)).toEqual({ kind: "config_current_context", context: "kira" });
	});

	it("use-context refuses an unknown name, lists what exists, and keeps the context", async () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		const io = collect();
		expect(await runCli(["--format", "json", "config", "use-context", "nosuch"], io.io)).toBe(EXIT_USAGE);
		const payload = parse(io.out);
		expect(payload.message).toContain("'nosuch'");
		expect(payload.message).toContain("kira, staging");
		const current = collect();
		await runCli(["--format", "json", "config", "current-context"], current.io);
		expect(parse(current.out)).toEqual({ kind: "config_current_context", context: "staging" });
	});

	it("current-context reports none with exit 0", async () => {
		const io = collect();
		expect(await runCli(["--format", "json", "config", "current-context"], io.io)).toBe(EXIT_OK);
		expect(parse(io.out)).toEqual({ kind: "config_current_context", context: null });
	});

	it("view reports the environment as effective and the context as overridden", async () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		process.env.SPELLKAVE_URL = "http://127.0.0.1:7649";
		const io = collect();
		expect(await runCli(["--format", "json", "config", "view"], io.io)).toBe(EXIT_OK);
		const payload = parse(io.out);
		expect(payload).toMatchObject({
			kind: "config_view",
			url: "http://127.0.0.1:7649",
			source: "environment",
			context: "staging",
			overridden_context: { name: "staging", url: "https://staging.example", db: "stage-db" },
		});
		expect(String(payload.reason)).toContain("environment");
		expect(JSON.stringify(payload)).not.toContain('"t"');
	});

	it("view reports an error instead of failing when nothing resolves", async () => {
		const io = collect();
		expect(await runCli(["--format", "json", "config", "view"], io.io)).toBe(EXIT_OK);
		expect(parse(io.out)).toMatchObject({ kind: "config_view", url: null, context: null });
	});

	// sk-vqzv: an unreadable credential must not hide the profile --profile names.
	it("view honours --profile and keeps its url and db when the credential cannot be read", async () => {
		writeCurrentContext(resolveCliPaths(), "staging");
		delete process.env.SK_TEST_TOKEN;
		const io = collect();
		expect(await runCli(["--format", "json", "--profile", "kira", "config", "view"], io.io)).toBe(EXIT_OK);
		expect(parse(io.out)).toMatchObject({
			kind: "config_view",
			url: "https://kira.example",
			db: "kira-db",
			source: "flag",
			profile: "kira",
			context: "staging",
			credential: "unavailable",
			credential_error: expect.stringContaining("SK_TEST_TOKEN"),
		});
		// Compatible: `error` keeps the text it had before, beside credential_error.
		expect(parse(io.out).error).toBe(parse(io.out).credential_error);
		const human = collect({ stdoutIsTTY: true, stdoutColumns: 160 });
		await runCli(["--profile", "kira", "config", "view"], human.io);
		expect(human.out.join("\n")).toMatch(/│ Error +│/);
		process.env.SK_TEST_TOKEN = "t";
		const ok = collect();
		await runCli(["--format", "json", "--profile", "kira", "config", "view"], ok.io);
		expect(parse(ok.out)).toMatchObject({ url: "https://kira.example", db: "kira-db", credential: "resolved" });
		expect(parse(ok.out)).not.toHaveProperty("credential_error");
	});

	it("view keeps the current context's url and db when its credential cannot be read; the environment still wins", async () => {
		writeCurrentContext(resolveCliPaths(), "kira");
		delete process.env.SK_TEST_TOKEN;
		const io = collect();
		await runCli(["--format", "json", "config", "view"], io.io);
		expect(parse(io.out)).toMatchObject({ url: "https://kira.example", db: "kira-db", source: "context", profile: "kira", credential: "unavailable" });
		process.env.SPELLKAVE_URL = "http://127.0.0.1:7649";
		process.env.SPELLKAVE_CONNECT_TOKEN = "";
		const env = collect();
		await runCli(["--format", "json", "config", "view"], env.io);
		expect(parse(env.out)).toMatchObject({ url: "http://127.0.0.1:7649", source: "environment" });
	});

	it("show names the current context", async () => {
		writeCurrentContext(resolveCliPaths(), "kira");
		const io = collect();
		await runCli(["--format", "json", "--no-target", "--no-default-bundle", "config", "show"], io.io);
		expect(parse(io.out)).toMatchObject({ kind: "config", current_context: "kira" });
		const human = collect({ stdoutIsTTY: true, stdoutColumns: 120 });
		await runCli(["config", "show"], human.io);
		expect(human.out.join("\n")).toContain(
			"World connection: context 'kira' (details: sk config view)",
		);
	});
});
