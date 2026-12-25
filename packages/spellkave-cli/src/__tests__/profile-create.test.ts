import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createNodeOperationHost } from "@spellkave/cli-plugin";
import { parsePersonaProfile, serializePersonaProfile, type CredentialRef } from "@spellkave/world-client";
import type { PlayerLookup, PlayerProvisioningClient, PlayerProvisioningOptions } from "@spellkave/host/node";
import { runCli, resolveLiveConnection } from "../cli.ts";

const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const secret = "synthetic-player-bearer";
function setup(env: NodeJS.ProcessEnv = {}) {
	const root = mkdtempSync(join(tmpdir(), "sk-persona-")); roots.push(root);
	vi.stubEnv("SPELLKAVE_HOME", root);
	const tokenPath = join(root, "state/personas/ada/credential.token");
	const profilePath = join(root, "config/profiles/ada.toml");
	let storedPath = tokenPath;
	const calls: string[] = [];
	const lookup = vi.fn(async (): Promise<PlayerLookup> => { calls.push("lookup"); return { actor: "18446744073709551615", bodyId: "107" }; });
	const mint = vi.fn(async () => {
		calls.push("mint"); let discard = () => {};
		return { identity: "a".repeat(64), persist(path: string) { calls.push("persist"); storedPath = path; mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, secret, { mode: 0o600, flag: "wx" }); discard = () => unlinkSync(path); }, discard() { calls.push("discard"); discard(); } };
	});
	const bind = vi.fn(async (): ReturnType<PlayerProvisioningClient["bind"]> => {
		calls.push("bind"); expect(readFileSync(storedPath, "utf8")).toBe(secret);
		expect(statSync(storedPath).mode & 0o777).toBe(0o600);
		return "bound";
	});
	const close = vi.fn(() => { calls.push("close"); });
	const open = vi.fn(async (_options: PlayerProvisioningOptions) => { calls.push("open"); return { client: { lookup, mint, bind }, close }; });
	const host = createNodeOperationHost({ SPELLKAVE_HOME: root, HOME: root, ...env }, root);
	const git = vi.spyOn(host, "run");
	const lines: string[] = [];
	const invoke = (args: string[] = [], name = "ada", format: "human" | "jsonl" | "toon" = "jsonl") => runCli([
		"--format", format, "config", "create-player", name, "--url", "http://world.invalid:3000", "--db", "named-world",
		"--body", "fixture/hero", "--operator-credential-file", "operator.token", ...args,
	], { out: (s) => lines.push(s), err: (s) => lines.push(s) }, undefined, undefined, { host, openPlayerProvisioning: open });
	return { root, tokenPath, profilePath, calls, lookup, mint, bind, close, open, host, git, lines, invoke };
}

it("creates a persona in a directory without git, persists before binding, and closes", async () => {
	const h = setup(); const listeners = process.listenerCount("SIGINT"); expect(await h.invoke()).toBe(0);
	expect(process.listenerCount("SIGINT")).toBe(listeners);
	expect(h.calls).toEqual(["open", "lookup", "mint", "persist", "bind", "close"]);
	expect(h.git).not.toHaveBeenCalled();
	const profile = parsePersonaProfile(readFileSync(h.profilePath, "utf8"));
	expect(profile.identity).toEqual({ role: "player", in_world_self: "fixture/hero", credential: { kind: "file", path: h.tokenPath } });
	expect(profile.connection).toEqual({ url: "http://world.invalid:3000", db: "named-world" });
	expect(h.lines.join("\n")).toContain('"actor_id":"18446744073709551615"');
	// The body id is the one PLAYER commands take with --actor.
	expect(h.lines.join("\n")).toContain('"body_id":"107"');
	expect(h.lines.join("\n")).not.toContain(secret);
	expect(existsSync(join(h.root, "state/current_context"))).toBe(false);
});

it.each(["profile", "credential"])("refuses an existing %s before opening the world", async (kind) => {
	const h = setup(); const path = kind === "profile" ? h.profilePath : h.tokenPath;
	mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, "existing");
	expect(await h.invoke()).toBe(2); expect(h.open).not.toHaveBeenCalled();
	expect(readFileSync(path, "utf8")).toBe("existing");
});

it.each(["../escape", "a..b"])("validates profile name %s before any world call", async (name) => {
	const h = setup(); expect(await h.invoke([], name)).toBe(1); expect(h.open).not.toHaveBeenCalled();
});

it.each(["body_not_found", "not_actor_body", "ambiguous_body"] as const)("returns %s without minting", async (rejected) => {
	const h = setup(); h.lookup.mockResolvedValue({ rejected });
	expect(await h.invoke()).toBe(2); expect(h.mint).not.toHaveBeenCalled(); expect(h.close).toHaveBeenCalledOnce();
	expect(h.lines.join("\n")).toContain(rejected); expect(h.lines.join("\n")).not.toContain(secret);
});

it("cleans up only the newly persisted credential after a known bind refusal", async () => {
	const h = setup(); h.bind.mockResolvedValue("rejected");
	expect(await h.invoke()).toBe(2); expect(existsSync(h.tokenPath)).toBe(false); expect(existsSync(h.profilePath)).toBe(false);
	expect(h.calls.slice(-2)).toEqual(["discard", "close"]); expect(h.lines.join("\n")).not.toContain(secret);
});

it("retains the token and gives recovery instructions for an unknown bind outcome", async () => {
	const h = setup(); h.bind.mockResolvedValue("unobserved");
	expect(await h.invoke()).toBe(1); expect(readFileSync(h.tokenPath, "utf8")).toBe(secret); expect(existsSync(h.profilePath)).toBe(false);
	expect(h.lines.join("\n")).toContain("Binding state is unknown"); expect(h.lines.join("\n")).toContain("Verify the binding");
	expect(h.lines.join("\n")).not.toContain(secret); expect(h.close).toHaveBeenCalledOnce();
	expect(await h.invoke()).toBe(2); expect(h.open).toHaveBeenCalledOnce();
});

it("retains credentials if the profile cannot be written after binding", async () => {
	const h = setup(); h.bind.mockImplementation(async () => { mkdirSync(h.profilePath, { recursive: true }); return "bound"; });
	expect(await h.invoke()).toBe(1); expect(readFileSync(h.tokenPath, "utf8")).toBe(secret);
	expect(h.lines.join("\n")).toContain("Binding succeeded but profile creation failed"); expect(h.lines.join("\n")).not.toContain(secret);
	expect(h.close).toHaveBeenCalledOnce();
});

it("creates an explicit author profile locally and resolves its file credential for live apply", async () => {
	const h = setup(); const credential = join(h.root, "operator.token"); writeFileSync(credential, "synthetic-operator-bearer");
	expect(await runCli(["--format", "jsonl", "config", "create-author", "operator", "--url", "http://world.invalid:3000", "--db", "named-world", "--credential-file", credential],
		{ out: (s) => h.lines.push(s), err: (s) => h.lines.push(s) }, undefined, undefined, { host: h.host, openPlayerProvisioning: h.open })).toBe(0);
	expect(h.open).not.toHaveBeenCalled(); expect(h.git).not.toHaveBeenCalled();
	expect(resolveLiveConnection("operator")).toMatchObject({ url: "http://world.invalid:3000", db: "named-world", token: "synthetic-operator-bearer" });
	expect(h.lines.join("\n")).not.toContain("synthetic-operator-bearer");
});

it("uses an explicit output file without a node-directory convention", async () => {
 const h = setup(); const destination = join(h.root, "named-world/players/custom.token");
 expect(await h.invoke(["--credential-file", destination])).toBe(0);
 expect(readFileSync(destination, "utf8")).toBe(secret);
 expect(parsePersonaProfile(readFileSync(h.profilePath, "utf8")).identity.credential).toEqual({ kind: "file", path: destination });
 expect(existsSync(h.tokenPath)).toBe(false);
});

it("redacts a thrown bind error and closes the setup connection", async () => {
 const h = setup(); h.bind.mockRejectedValue(new Error(secret));
 expect(await h.invoke()).toBe(1); expect(h.close).toHaveBeenCalledOnce();
 expect(h.lines.join("\n")).not.toContain(secret); expect(h.lines.join("\n")).toContain("Binding state is unknown");
});

it("uses the injected memory host for author-profile writes and credential reads", async () => {
	const h = setup();
	const { createMemoryOperationHost } = await import("@spellkave/tool-contracts/operation/testing");
	const credential = join(h.root, "memory-operator.token");
	const profile = join(h.root, "config/profiles/memory-author.toml");
	const host = createMemoryOperationHost({ cwd: h.root, env: { SPELLKAVE_HOME: h.root }, files: { [credential]: "memory-bearer" } });
	expect(await runCli(["--format", "jsonl", "config", "create-author", "memory-author", "--url", "http://world.invalid", "--db", "memory-world", "--credential-file", credential],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host })).toBe(0);
	expect(parsePersonaProfile(host.readFile(profile)!)).toMatchObject({ identity: { credential: { kind: "file", path: credential } } });
	expect(existsSync(profile)).toBe(false);
	expect(h.lines.join("\n")).not.toContain("memory-bearer");
});

it("uses the same injected memory host for connected profile creation", async () => {
	const h = setup();
	const { createMemoryOperationHost } = await import("@spellkave/tool-contracts/operation/testing");
	const host = createMemoryOperationHost({ cwd: h.root, env: { SPELLKAVE_HOME: h.root } });
	const persist = vi.fn((path: string) => host.writeFile(path, secret, { exclusive: true, mode: 0o600 }));
	const mint = vi.fn(async () => ({ identity: "a".repeat(64), persist, discard() { host.remove(h.tokenPath); } }));
	const close = vi.fn();
	const open = vi.fn(async () => ({ client: { lookup: h.lookup, mint, bind: async () => "bound" as const }, close }));
	expect(await runCli(["--format", "jsonl", "config", "create-player", "ada", "--url", "http://world.invalid", "--db", "memory-world", "--body", "fixture/hero", "--operator-credential-file", "operator.token"],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host, openPlayerProvisioning: open })).toBe(0);
	expect(persist).toHaveBeenCalledExactlyOnceWith(h.tokenPath);
	expect(parsePersonaProfile(host.readFile(h.profilePath)!)).toMatchObject({ identity: { role: "player" } });
	expect(existsSync(h.profilePath)).toBe(false);
	expect(close).toHaveBeenCalledOnce();
	expect(h.lines.join("\n")).not.toContain(secret);
});

it.each(["open", "lookup", "mint", "persist", "close"] as const)("redacts credential-like raw %s errors in both streams", async stage => {
	const h = setup(), error = new Error(secret);
	if (stage === "open") h.open.mockRejectedValue(error);
	if (stage === "lookup") h.lookup.mockRejectedValue(error);
	if (stage === "mint") h.mint.mockRejectedValue(error);
	if (stage === "persist") h.mint.mockResolvedValue({ identity: "a".repeat(64), persist() { throw error; }, discard() {} });
	if (stage === "close") h.close.mockImplementation(() => { throw error; });
	expect(await h.invoke()).toBe(1);
	expect(h.lines.join("\n")).not.toContain(secret);
	expect(h.lines.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "infra", message: `Profile provisioning failed at ${stage}.` }]);
	expect(h.close).toHaveBeenCalledTimes(stage === "open" ? 0 : 1);
});

it("successful player and author creation preserve an existing selected context", async () => {
	const h = setup(), context = join(h.root, "state/current_context");
	mkdirSync(join(h.root, "state"), { recursive: true }); writeFileSync(context, "keep-this-context\n");
	expect(await h.invoke()).toBe(0); expect(readFileSync(context, "utf8")).toBe("keep-this-context\n");
	const credential = join(h.root, "operator.token"); writeFileSync(credential, secret);
	expect(await runCli(["--format", "jsonl", "config", "create-author", "operator", "--url", "http://world.invalid", "--db", "test", "--credential-file", credential],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host: h.host })).toBe(0);
	expect(readFileSync(context, "utf8")).toBe("keep-this-context\n"); expect(h.lines.join("\n")).not.toContain(secret);
});


it.each(["human", "jsonl", "toon"] as const)("keeps credential contents out of %s output, including typed injected failures", async format => {
	const h = setup();
	const { OperationError } = await import("@spellkave/tool-contracts/operation");
	h.mint.mockRejectedValue(new OperationError("connection", secret));
	expect(await h.invoke([], "ada", format)).toBe(1);
	expect(h.lines.join("\n")).not.toContain(secret); expect(h.lines.join("\n")).toContain("Profile provisioning failed at mint.");
});

it("retains a raw provisioning error only as the native in-memory cause", async () => {
	const h = setup(), error = new Error(secret); h.mint.mockRejectedValue(error);
	const { prepareProfileCreate } = await import("../profile-create.ts");
	const prepared = prepareProfileCreate("create-player", ["ada", "--url", "http://world.invalid", "--db", "test", "--body", "fixture/hero", "--operator-credential-file", "operator.token"], h.host, h.open);
	if (prepared.kind !== "invocation") throw new Error("expected invocation");
	const context = { host: h.host, config: {}, out: { format: "jsonl" as const, err() {}, hint() {}, record() {} }, resolveConnection() { throw new Error("unused"); } };
	const signal = new AbortController().signal;
	const resource = await prepared.verb.acquire!(prepared.params, context, signal);
	try {
		await expect(prepared.verb.operation.run(prepared.params, { host: h.host, config: {}, signal, world: resource.world })).rejects.toMatchObject({
			message: "Profile provisioning failed at mint.", cause: error,
		});
	} finally { await resource.close(); }
	expect(h.close).toHaveBeenCalledOnce();
});

it("cancels late profile acquisition, closes once and never mints or selects context", async () => {
	const h = setup(); let started!: () => void, finish!: (value: Awaited<ReturnType<typeof h.open>>) => void;
	const starting = new Promise<void>(resolve => { started = resolve; });
	const acquired = new Promise<Awaited<ReturnType<typeof h.open>>>(resolve => { finish = resolve; });
	const listeners = new Set<() => void>();
	const running = runCli(["config", "create-player", "ada", "--url", "http://world.invalid", "--db", "test", "--body", "fixture/hero", "--operator-credential-file", "operator.token"],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host: h.host,
			invocation: { interrupts: { subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; } } },
			openPlayerProvisioning: async options => { expect(options.signal.aborted).toBe(false); started(); return acquired; },
		});
	await starting; for (const listener of listeners) listener(); finish({ client: { lookup: h.lookup, mint: h.mint, bind: h.bind }, close: h.close });
	expect(await running).toBe(1); expect(h.close).toHaveBeenCalledOnce(); expect(h.mint).not.toHaveBeenCalled(); expect(listeners.size).toBe(0);
	expect(existsSync(join(h.root, "state/current_context"))).toBe(false); expect(h.lines.join("\n")).not.toContain(secret);
});

it("awaits provisioning close before publishing a successful profile result", async () => {
	const h = setup(); let started!: () => void, finish!: () => void;
	const closing = new Promise<void>(resolve => { started = resolve; }), finished = new Promise<void>(resolve => { finish = resolve; });
	const running = runCli(["config", "create-player", "ada", "--url", "http://world.invalid", "--db", "test", "--body", "fixture/hero", "--operator-credential-file", "operator.token"],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host: h.host,
			openPlayerProvisioning: async () => ({ client: { lookup: h.lookup, mint: h.mint, bind: h.bind }, async close() { h.close(); started(); await finished; } }),
		});
	await closing; expect(h.lines).toEqual([]); finish(); expect(await running).toBe(0);
	expect(h.close).toHaveBeenCalledOnce(); expect(h.lines.join("\n")).not.toContain(secret);
});

it.each(["human", "jsonl", "toon"] as const)("shows profile/config metadata in %s without reading credential contents into output", async format => {
	const h = setup(); expect(await h.invoke()).toBe(0);
	for (const command of [["--profile", "ada", "config", "view"], ["config", "get-contexts"], ["config", "show"]]) {
		const lines: string[] = [];
		expect(await runCli(["--format", format, ...command], { out: line => lines.push(line), err: line => lines.push(line) })).toBe(0);
		expect(lines.join("\n")).not.toContain(secret);
		if (format === "jsonl" && command.includes("view")) expect(JSON.parse(lines[0]!)).toMatchObject({ kind: "config_view", credential: "resolved" });
	}
	expect(existsSync(join(h.root, "state/current_context"))).toBe(false);
});

it("refuses unavailable operator credentials before any world can be opened", async () => {
	const h = setup();
	expect(await runCli(["--format", "jsonl", "config", "create-player", "ada", "--url", "http://world.invalid", "--db", "test", "--body", "fixture/hero", "--operator-credential-file", "missing-operator.token"],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host: h.host })).toBe(1);
	expect(h.lines.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "usage", command: "create-player", message: "Cannot read an operator bearer from the explicit credential file.", reason: "configuration" }]);
	expect(existsSync(h.profilePath)).toBe(false); expect(existsSync(join(h.root, "state/current_context"))).toBe(false);
});


function operatorProfile(h: ReturnType<typeof setup>, credential: CredentialRef | undefined, role = "author", url = "https://hosted.invalid") {
	const path = join(h.root, "config/profiles/operator.toml");
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, serializePersonaProfile({ connection: { url, db: "operator-world", env: "operator-only-metadata" },
		identity: { role, in_world_self: "0", ...(credential === undefined ? {} : { credential }) }, defaults: {} }));
	return path;
}
function fromOperator(h: ReturnType<typeof setup>, args: string[] = [], command = ["player", "create"]) {
	return runCli(["--format", "jsonl", ...command, "ada", "--body", "fixture/hero", ...args],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host: h.host, openPlayerProvisioning: h.open });
}

it.each(["file", "env_var", "inline", "login"] as const)("resolves an operator %s credential privately through either spelling", async kind => {
	const bearer = "synthetic-operator-private-token", h = setup({ TEST_OPERATOR_TOKEN: bearer });
	const credential = join(h.root, "operator.token"); writeFileSync(credential, `  ${bearer}  \nignored-second-line`);
	const refs = { file: { kind: "file", path: credential }, env_var: { kind: "env_var", name: "TEST_OPERATOR_TOKEN" }, inline: { kind: "inline", value: bearer } } as const;
	// Host-owned sources deliberately differ from the ambient process environment.
	mkdirSync(join(h.root, ".config/spacetime"), { recursive: true });
	writeFileSync(join(h.root, ".config/spacetime/cli.toml"), `spacetimedb_token = "${bearer}"`);
	operatorProfile(h, kind === "login" ? undefined : refs[kind]);
	h.open.mockImplementation(async options => {
		expect(options).toMatchObject({ url: "https://hosted.invalid", db: "operator-world" });
		expect(options.operatorCredentialFile).toBeUndefined();
		expect(options.resolveOperatorCredential!()).toBe(bearer);
		expect(JSON.stringify(options)).not.toContain(bearer);
		return { client: { lookup: h.lookup, mint: h.mint, bind: h.bind }, close: h.close };
	});
	const { prepareProfileCreate } = await import("../profile-create.ts");
	const prepared = prepareProfileCreate("create-player", ["ada", "--body", "fixture/hero", "--operator-profile", "operator"], h.host, h.open);
	expect(JSON.stringify(prepared)).not.toContain(bearer);
	expect(JSON.stringify(prepared)).not.toContain("operator.token");
	expect(await fromOperator(h, ["--operator-profile", "operator"], kind === "file" ? ["config", "create-player"] : ["player", "create"])).toBe(0);
	const profile = readFileSync(h.profilePath, "utf8");
	expect(parsePersonaProfile(profile)).toMatchObject({ connection: { url: "https://hosted.invalid", db: "operator-world" },
		identity: { role: "player", credential: { kind: "file", path: h.tokenPath } } });
	for (const text of [profile, h.lines.join("\n")]) {
		expect(text).not.toContain(bearer); expect(text).not.toContain("TEST_OPERATOR_TOKEN"); expect(text).not.toContain(secret);
	}
});

it.each(["--url", "--db", "--operator-credential-file"])("rejects --operator-profile with %s before provisioning", async flag => {
	const h = setup();
	expect(await fromOperator(h, ["--operator-profile", "operator", flag, "conflict"])).toBe(1);
	expect(h.open).not.toHaveBeenCalled(); expect(h.lines.join("\n")).toContain("mutually exclusive");
});

it("uses only the selected AUTHOR context and announces its name on stderr", async () => {
	const h = setup(); mkdirSync(join(h.root, ".git"));
	operatorProfile(h, { kind: "inline", value: "synthetic-operator" }, "author", "http://127.0.0.1:3000");
	const { writeCurrentContext, resolveCliPaths } = await import("@spellkave/world-client/node");
	const context = writeCurrentContext(resolveCliPaths({ env: h.host.env }), "operator", h.root);
	vi.stubEnv("SPELLKAVE_URL", "https://unrelated.invalid");
	const out: string[] = [], err: string[] = [];
	expect(await runCli(["--format", "jsonl", "player", "create", "ada", "--body", "fixture/hero"],
		{ out: s => out.push(s), err: s => err.push(s) }, undefined, undefined, { host: h.host, openPlayerProvisioning: h.open })).toBe(0);
	expect(err).toEqual(["Using AUTHOR context operator profile 'operator'."]);
	expect(out.join("\n")).not.toContain("Using AUTHOR");
	expect(h.open.mock.calls[0]![0]).toMatchObject({ url: "http://127.0.0.1:3000", db: "operator-world" });
	expect(readFileSync(context, "utf8")).toBe("operator\n");
});

it.each(["none", "missing", "player"])("refuses %s AUTHOR context without falling back to environment", async kind => {
	const h = setup(); mkdirSync(join(h.root, ".git"));
	const { writeCurrentContext, resolveCliPaths } = await import("@spellkave/world-client/node");
	const paths = resolveCliPaths({ env: h.host.env });
	if (kind !== "none") writeCurrentContext(paths, "operator", h.root);
	if (kind === "player") operatorProfile(h, { kind: "inline", value: "synthetic-operator" }, "player");
	vi.stubEnv("SPELLKAVE_URL", "https://unrelated.invalid");
	expect(await fromOperator(h)).toBe(1); expect(h.open).not.toHaveBeenCalled(); expect(h.lines.join("\n")).toContain(kind === "missing" ? "Cannot load operator profile" : "AUTHOR");
});

it.each(["body_not_found", "bind_rejected", "bind_unobserved", "destination_exists"])("preserves operator-profile refusal behavior: %s", async refusal => {
	const h = setup(); operatorProfile(h, { kind: "inline", value: "synthetic-operator" });
	if (refusal === "body_not_found") h.lookup.mockResolvedValue({ rejected: "body_not_found" });
	if (refusal === "bind_rejected") h.bind.mockResolvedValue("rejected");
	if (refusal === "bind_unobserved") h.bind.mockResolvedValue("unobserved");
	if (refusal === "destination_exists") { mkdirSync(join(h.tokenPath, ".."), { recursive: true }); writeFileSync(h.tokenPath, "keep"); }
	expect(await fromOperator(h, ["--operator-profile", "operator"])).toBe(refusal === "bind_unobserved" ? 1 : 2);
	expect(existsSync(h.profilePath)).toBe(false);
	if (refusal === "destination_exists") { expect(h.open).not.toHaveBeenCalled(); expect(readFileSync(h.tokenPath, "utf8")).toBe("keep"); }
	else expect(existsSync(h.tokenPath)).toBe(refusal === "bind_unobserved");
	expect(h.lines.join("\n")).not.toContain(secret); expect(h.lines.join("\n")).not.toContain("synthetic-operator");
});

it.each(["missing", "malformed", "unreadable", "reader_error", "credential", "empty_credential", "env_var", "login", "inline", "invalid_credential"] as const)("reports a safe cause for the %s operator profile failure", async kind => {
	const h = setup();
	const profilePath = join(h.root, "config/profiles/operator.toml");
	const credentialPath = join(h.root, "missing.token");
	let reason: string;
	if (kind === "missing") reason = `Cannot load operator profile 'operator': profile not found at ${JSON.stringify(profilePath)}.`;
	else if (kind === "malformed") {
		const path = operatorProfile(h, undefined); writeFileSync(path, "synthetic-secret-invalid-TOML");
		reason = "Cannot load operator profile 'operator': invalid profile file.";
	} else if (kind === "unreadable" || kind === "reader_error") {
		operatorProfile(h, undefined);
		const readFile = h.host.readFile.bind(h.host);
		vi.spyOn(h.host, "readFile").mockImplementation(path => {
			if (path === profilePath) {
				if (kind === "reader_error") throw new Error("synthetic-secret-reader-error");
				return null;
			}
			return readFile(path);
		});
		reason = "Cannot load operator profile 'operator': profile file unreadable.";
	} else {
		if (kind === "credential" || kind === "empty_credential") {
			operatorProfile(h, { kind: "file", path: credentialPath });
			if (kind === "empty_credential") writeFileSync(credentialPath, "");
			reason = "credential file unreadable or empty";
		} else if (kind === "env_var") {
			vi.stubEnv("TEST_MISSING_OPERATOR_TOKEN", "synthetic-secret-ambient-token");
			operatorProfile(h, { kind: "env_var", name: "TEST_MISSING_OPERATOR_TOKEN" });
			reason = 'env_var "TEST_MISSING_OPERATOR_TOKEN" not set or empty';
		} else if (kind === "invalid_credential") {
			operatorProfile(h, { kind: "inline", value: "synthetic-secret-invalid\n" });
			reason = "credential lookup or validation failed";
		} else if (kind === "inline") {
			operatorProfile(h, { kind: "inline", value: "" }); reason = "inline credential empty";
		} else {
			operatorProfile(h, undefined); reason = "login lookup failed";
		}
		reason = kind === "invalid_credential"
			? `Cannot resolve the credential of operator profile "operator": ${reason}.`
			: `Cannot resolve the credential of operator profile 'operator': ${reason}.`;
	}
	expect(await runCli(["--format", "jsonl", "player", "create", "ada", "--body", "fixture/hero", "--operator-profile", "operator"],
		{ out: s => h.lines.push(s), err: s => h.lines.push(s) }, undefined, undefined, { host: h.host })).toBe(1);
	expect(h.lines.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "usage", command: "create-player", reason: "configuration", message: reason }]);
	expect(h.lines.join("\n")).not.toContain("synthetic-secret"); expect(existsSync(h.profilePath)).toBe(false);
});


it("uses an explicit operator profile ahead of a dangling context and last-used profile", async () => {
	const h = setup(); mkdirSync(join(h.root, ".git"));
	operatorProfile(h, { kind: "inline", value: "synthetic-operator" });
	const { writeCurrentContext, resolveCliPaths } = await import("@spellkave/world-client/node");
	const { scopedLastUsedProfileFile } = await import("@spellkave/world-client");
	const paths = resolveCliPaths({ env: h.host.env });
	writeCurrentContext(paths, "missing-context", h.root);
	const lastUsed = scopedLastUsedProfileFile(paths, h.root);
	mkdirSync(join(lastUsed, ".."), { recursive: true }); writeFileSync(lastUsed, "missing-player\n");
	expect(await fromOperator(h, ["--operator-profile", "operator"])).toBe(0);
	expect(h.lines.join("\n")).not.toContain("Using AUTHOR");
	expect(readFileSync(lastUsed, "utf8")).toBe("missing-player\n");
});
