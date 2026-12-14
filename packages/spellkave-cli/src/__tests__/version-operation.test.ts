import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { authoringCorpusRevision } from "@spellkave/author-tools";
import { defineGroup, definePlugin } from "@spellkave/cli-plugin";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createVersionOperation } from "../index.ts";
import { checkoutCommit, cliPackageVersion, installationVersions, readPackageVersion } from "../package-version.ts";
import { defaultPluginSource, inspectPlugins } from "../plugins.ts";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

const dirs: string[] = [];
function scratch() { const dir = mkdtempSync(join(tmpdir(), "sk-version-")); dirs.push(dir); return dir; }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });

it("exposes a world-free operation with strict contract-derived arguments and a JSON value", async () => {
	const record = { cli: { name: "@spellkave/cli", version: "1.2.3" }, ...installationVersions(), plugins: [
		{ name: "one", version: "2.3.4", source: "/one/package.json" }, { name: "two", version: null, source: null },
	] };
	const read = vi.fn(() => record), operation = createVersionOperation(read);
	const host = createMemoryOperationHost(), context = { host, config: {}, signal: new AbortController().signal };
	expect(operation.name).toBe("version"); expect(operation.world).toBe("none");
	expect(await operation.run({}, context)).toEqual({ kind: "ok", value: record });
	await expect(operation.run({ extra: true } as {}, context)).rejects.toThrow();
	expect(read).toHaveBeenCalledOnce(); expect(JSON.parse(JSON.stringify(record))).toEqual(record);
});

it.each([["--format", "json", "version"], ["--format", "json", "--version"], ["--format", "jsonl", "version"]].map(argv => ({ argv })))("prints the same JSON record for $argv without a server or process", async ({ argv }) => {
	const entries = [{ package: "@example/one", group: "one" }, { package: "@example/two", group: "two" }];
	const load = vi.fn(async (name: string) => definePlugin({ package: name, root: defineGroup({ name: entries.find(e => e.package === name)!.group, description: "Test plugin", children: [] }) }));
	const packageVersion = vi.fn((name: string) => ({ name, version: name === "@example/one" ? "2.3.4" : null, source: `/${name}/package.json` }));
	const capture = collect(), host = createMemoryOperationHost(), run = vi.spyOn(host, "run"), connect = vi.fn(), ensure = vi.fn();
	expect(await runCli(argv, capture.io, connect, ensure, { plugins: { entries, load, packageVersion }, host })).toBe(0);
	expect(capture.out).toHaveLength(1); expect(capture.err).toEqual([]);
	const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
	const record = JSON.parse(capture.out[0]!);
	const client = JSON.parse(readFileSync(new URL("../../../spellkave-world-client/package.json", import.meta.url), "utf8"));
	expect(record).toEqual({
		cli: { name: pkg.name, version: pkg.version, commit: expect.stringMatching(/^[a-f0-9]{40,64}$/) },
		docs: { revision: authoringCorpusRevision },
		bindings: { name: "@spellkave/bindings", version: client.dependencies["@spellkave/bindings"] },
		plugins: entries.map(e => packageVersion(e.package)),
	});
	expect(load).toHaveBeenCalledTimes(2); expect(connect).not.toHaveBeenCalled(); expect(ensure).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled();
});

it("reports null metadata for an injected loader without package information", async () => {
	const capture = collect();
	expect(await runCli(["--format", "json", "version"], capture.io, undefined, undefined, { plugins: { entries: [{ package: "unknown", group: "unknown" }],
		load: async () => definePlugin({ package: "unknown", root: defineGroup({ name: "unknown", description: "Unknown", children: [] }) }) } })).toBe(0);
	expect(JSON.parse(capture.out[0]!).plugins).toEqual([{ name: "unknown", version: null, source: null }]);
});

it("includes inspected packages with an incompatible plugin contract", async () => {
	const capture = collect();
	expect(await runCli(["--format", "json", "--version"], capture.io, undefined, undefined, { plugins: {
		entries: [{ package: "incompatible", group: "incompatible" }],
		load: async () => ({ contractVersion: -1 }),
		packageVersion: name => ({ name, version: "0.1.0", source: "/incompatible/package.json" }),
	} })).toBe(0);
	expect(JSON.parse(capture.out[0]!).plugins).toEqual([{ name: "incompatible", version: "0.1.0", source: "/incompatible/package.json" }]);
});

it("reads the resolved external package manifest at runtime even when exports hide it", async () => {
	const root = realpathSync(scratch()), packageDir = join(root, "node_modules", "external-version"); mkdirSync(packageDir, { recursive: true });
	const manifest = join(root, "package.json"), source = join(packageDir, "package.json");
	writeFileSync(manifest, JSON.stringify({ sk: { plugins: [{ package: "external-version", group: "external" }] } }));
	writeFileSync(join(packageDir, "index.mjs"), 'export default { package: "external-version", root: { kind: "group", name: "external", description: "External", children: [] } };');
	const pkg = { name: "external-version", version: "4.5.6", type: "module", exports: "./index.mjs" };
	writeFileSync(source, JSON.stringify(pkg)); vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", manifest);
	const loader = defaultPluginSource();
	expect((await inspectPlugins(loader))[0]!.packageVersion).toEqual({ name: pkg.name, version: "4.5.6", source });
	writeFileSync(source, JSON.stringify({ ...pkg, version: "4.5.7" }));
	expect(loader.packageVersion!(pkg.name).version).toBe("4.5.7");
	writeFileSync(source, JSON.stringify({ name: pkg.name }));
	expect(loader.packageVersion!(pkg.name).version).toBeNull();
	expect(readPackageVersion(join(root, "missing.mjs"), "not-a-package")).toEqual({ name: "not-a-package", version: null, source: null });
});

it("reads detached, loose and packed worktree HEADs and omits unavailable commits", () => {
	const root = scratch(), gitDir = join(root, ".git"), sha = "a".repeat(40); mkdirSync(gitDir);
	expect(checkoutCommit(root)).toBeUndefined();
	writeFileSync(join(gitDir, "HEAD"), sha); expect(checkoutCommit(root)).toBe(sha);
	writeFileSync(join(gitDir, "HEAD"), "ref: refs/heads/main\n");
	writeFileSync(join(gitDir, "packed-refs"), `${sha} refs/heads/main\n`); expect(checkoutCommit(root)).toBe(sha);
	const worktree = join(root, "worktree"), workGit = join(gitDir, "worktrees", "test"); mkdirSync(workGit, { recursive: true }); mkdirSync(worktree);
	writeFileSync(join(worktree, ".git"), `gitdir: ${workGit}\n`); writeFileSync(join(workGit, "commondir"), "../..\n"); writeFileSync(join(workGit, "HEAD"), "ref: refs/heads/main\n");
	expect(checkoutCommit(worktree)).toBe(sha);
	mkdirSync(join(gitDir, "refs", "heads"), { recursive: true }); writeFileSync(join(gitDir, "refs", "heads", "main"), "b".repeat(40));
	expect(checkoutCommit(worktree)).toBe("b".repeat(40));
	expect(cliPackageVersion().name).toBe("@spellkave/cli");
});

it.each([["version", "extra"], ["--version", "extra"]].map(argv => ({ argv })))("rejects extra arguments for $argv", async ({ argv }) => {
	const capture = collect(); expect(await runCli(argv, capture.io, undefined, undefined, { plugins: { entries: [], load: vi.fn() } })).toBe(1);
	expect(capture.err.join("\n")).toContain("takes no arguments");
	expect(capture.out).toEqual([]);
});

it.each(["version", "--version"])("renders installed metadata as text for %s without connecting", async command => {
	const capture = collect(), connect = vi.fn(), ensure = vi.fn();
	expect(await runCli(["--format", "human", command], capture.io, connect, ensure, { plugins: { entries: [], load: vi.fn() } })).toBe(0);
	expect(capture.out[0]).toContain(`@spellkave/cli ${cliPackageVersion().version}`);
	expect(capture.out[0]).toContain(`Source revision: ${cliPackageVersion().commit}`);
	expect(capture.out[0]).toContain(`Docs corpus revision: ${authoringCorpusRevision}`);
	expect(capture.out[0]).toContain(`@spellkave/bindings ${installationVersions().bindings.version}`);
	expect(connect).not.toHaveBeenCalled(); expect(ensure).not.toHaveBeenCalled();
});

it("uses packed provenance before checkout metadata and reports missing provenance honestly", () => {
	const root = scratch(), source = join(root, "packages", "cli", "package.json");
	mkdirSync(join(root, "packages", "cli"), { recursive: true });
	const pkg = { name: "@spellkave/cli", version: "0.0.0-ci" }, packedCommit = "c".repeat(40);
	writeFileSync(source, JSON.stringify(pkg));
	expect(cliPackageVersion(source)).toEqual(pkg);
	writeFileSync(source, JSON.stringify({ ...pkg, gitHead: packedCommit }));
	expect(cliPackageVersion(source)).toEqual({ ...pkg, commit: packedCommit });
	mkdirSync(join(root, ".git")); writeFileSync(join(root, ".git", "HEAD"), "d".repeat(40));
	expect(cliPackageVersion(source).commit).toBe(packedCommit);
	writeFileSync(source, JSON.stringify({ ...pkg, gitHead: "invalid" }));
	expect(cliPackageVersion(source).commit).toBe("d".repeat(40));
});
