import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import { runCli } from "../cli.ts";
import { createPagesPlugin } from "../pages/plugin.ts";
import { createNodePagesIO } from "../pages/node.ts";
import { createPagesOperations, MAX_SEARCH_BYTES, sites } from "../pages/operations.ts";
import { collect } from "./helpers.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });
function directory() { const dir = mkdtempSync(join(tmpdir(), "sk-pages-")); dirs.push(dir); return dir; }
const raw = "---\ntitle: Café\n---\n# Café\nA spell in the body.\n";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
function fixture() {
	const root = directory();
	const pages = ["unverified", "verified", "planned"].map((quality, i) => ({
		path: `guide-${i}`, source: `guides/page-${i}.md`, raw: `/raw/guides/page-${i}.md`,
		group: i === 2 ? "reference" : "guides", title: i === 2 ? "Special heading" : "Café guide",
		summary: "A useful summary", kind: "guide", audience: ["agent"], quality,
		tags: ["magic"], generated: false, updated: null as string | null, sha256: sha256(raw),
	}));
	const corpus = { site: "sdk", repository: "https://github.com/b4mad-technologies/sk-sdk", revision: "a".repeat(40), built: "2026-12-12T00:00:00Z", pages };
	const files = new Map<string, string>([["corpus.json", JSON.stringify(corpus)], ...pages.map(p => [p.raw.slice(1), raw] as [string, string])]);
	for (const [path, text] of files) { const file = join(root, path); mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, text); }
	const requests: { url: string; init?: RequestInit }[] = [];
	const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
		requests.push({ url: String(url), init });
		const path = new URL(String(url)).pathname.replace(/^\/docs\//, "");
		return new Response(files.get(path) ?? "missing", { status: files.has(path) ? 200 : 404, headers: { "content-type": path.endsWith(".json") ? "application/json" : "text/markdown" } });
	});
	return { root, files, corpus, fetcher, requests };
}
function context(config: Record<string, string> = {}): OperationContext {
	return { host: createMemoryOperationHost(), signal: new AbortController().signal,
		config: Object.fromEntries(Object.entries(config).map(([k, value]) => [k, { value, source: "project" }])) };
}
function setup(transport: "local" | "https") {
	const f = fixture(), io = createNodePagesIO(f.fetcher), operations = createPagesOperations(io);
	const ctx = context(transport === "local" ? { "pages.sdk.checkout": f.root } : { "pages.sdk.url": "https://fixture.invalid/docs/" });
	return { ...f, io, operations, ctx };
}
async function cli(args: string[], io = createNodePagesIO(), config: Record<string, string> = {}) {
	const home = directory(); vi.stubEnv("SPELLKAVE_HOME", home);
	mkdirSync(join(home, "config"));
	// Use real config resolution rather than injecting operation configuration into dispatch.
	const tables = new Map<string, string[]>();
	for (const [key, value] of Object.entries(config)) { const index = key.lastIndexOf("."), table = key.slice(0, index); tables.set(table, [...(tables.get(table) ?? []), `${key.slice(index + 1)} = ${JSON.stringify(value)}`]); }
	const sections = [...tables].map(([table, entries]) => `[${table}]\n${entries.join("\n")}\n`);
	writeFileSync(join(home, "config/config.toml"), sections.join("\n"));
	const out = collect(), plugin = createPagesPlugin(io);
	const code = await runCli(args, out.io, undefined, undefined, { host: createMemoryOperationHost(), plugins: { entries: [{ package: plugin.package, group: "pages" }], load: async () => ({ default: plugin }) } });
	return { code, text: out.out.join("\n"), error: out.err.join("\n") };
}

describe.each(["local", "https"] as const)("pages %s transport", transport => {
	it("lists and filters metadata without fetching raw; reads exact front matter and checks provenance", async () => {
		const f = setup(transport);
		expect(await f.operations.list.run({ group: "guides", quality: "verified", kind: "guide" }, f.ctx)).toMatchObject({ kind: "ok", value: { site: "sdk", pages: [{ id: "sdk:guide-1", quality: "verified" }] } });
		expect(f.requests.every(r => r.url.endsWith("corpus.json"))).toBe(true);
		expect(await f.operations.read.run({ page: "sdk:guide-0" }, f.ctx)).toMatchObject({ kind: "ok", value: { markdown: raw, revision: "a".repeat(40), sha256: sha256(raw) } });
	});
	it("searches metadata and raw body; verified first at equal score; status reads only the corpus", async () => {
		const f = setup(transport);
		for (const query of ["Café", "useful", "magic", "spell"]) {
			const result = await f.operations.search.run({ query }, f.ctx);
			expect(result).toMatchObject({ kind: "ok", value: { hits: [{ id: "sdk:guide-1", quality: "verified" }, { id: "sdk:guide-0" }, { id: "sdk:guide-2" }], truncated: false } });
		}
		f.requests.splice(0);
		expect(await f.operations.status.run({ site: "sdk" }, f.ctx)).toMatchObject({ kind: "ok", value: { sites: [{ site: "sdk", reachability: "reachable", revision: "a".repeat(40), built: f.corpus.built, pages: 3, quality: { verified: 1, unverified: 1, planned: 1 } }] } });
		expect(f.requests.every(r => r.url.endsWith("corpus.json"))).toBe(true);
	});
	it("refuses checksum mismatch before returning any markdown", async () => {
		const f = setup(transport), path = f.corpus.pages[0]!.raw;
		f.files.set(path.slice(1), "tampered"); writeFileSync(join(f.root, path), "tampered");
		await expect(f.operations.read.run({ page: "sdk:guide-0" }, f.ctx)).rejects.toMatchObject({ code: "integrity" });
	});
	it("refuses malformed corpus, duplicate paths and traversal", async () => {
		for (const change of [(c: ReturnType<typeof fixture>["corpus"]) => { c.revision = "short"; },
			(c: ReturnType<typeof fixture>["corpus"]) => { c.pages[0]!.raw = "../secret"; },
			(c: ReturnType<typeof fixture>["corpus"]) => { c.pages[0]!.path = c.pages[1]!.path; },
			(c: ReturnType<typeof fixture>["corpus"]) => { c.site = "other"; }]) {
			const f = setup(transport); change(f.corpus); const data = JSON.stringify(f.corpus);
			f.files.set("corpus.json", data); writeFileSync(join(f.root, "corpus.json"), data);
			await expect(f.operations.list.run({}, f.ctx)).rejects.toMatchObject({ code: "invalid_corpus" });
		}
	});
});

it("uses checkout flag before configured checkout and HTTPS URL; refuses symlink escapes", async () => {
	const f = setup("https");
	expect(await f.operations.read.run({ page: "sdk:guide-0", checkout: f.root }, f.ctx)).toMatchObject({ kind: "ok" });
	expect(f.requests).toHaveLength(0);
	const outside = directory(); writeFileSync(join(outside, "corpus.json"), JSON.stringify(f.corpus));
	const root = directory(); symlinkSync(join(outside, "corpus.json"), join(root, "corpus.json"));
	await expect(f.operations.list.run({ checkout: root }, f.ctx)).rejects.toMatchObject({ code: "refused" });
});
it("refuses private remote sites without a token and reports them in status and --all", async () => {
	const f = setup("https");
	await expect(f.operations.list.run({ site: "meta" }, f.ctx)).rejects.toMatchObject({ code: "refused", message: expect.stringContaining("service-token file") });
	expect(f.requests).toHaveLength(0);
	expect(await f.operations.status.run({ site: "meta" }, f.ctx)).toMatchObject({ kind: "ok", value: { sites: [{ reachability: "refused" }] } });
	const result = await f.operations.search.run({ all: true, query: "spell" }, f.ctx);
	expect(result.kind === "ok" && result.value.errors.filter(e => e.code === "refused")).toHaveLength(4);
});
it.each([302, 401, 403, 200])("refuses Access redirects and HTML (%i) without following redirects", async status => {
	const f = setup("https"), fetcher = vi.fn(async () => new Response("<!doctype html><html>Access login</html>", { status, headers: { "content-type": "text/html", location: "https://login.invalid/" } }));
	await expect(createPagesOperations(createNodePagesIO(fetcher)).list.run({}, f.ctx)).rejects.toMatchObject({ code: "refused" });
	expect(fetcher).toHaveBeenCalledOnce(); expect(fetcher.mock.calls[0]).toBeDefined();
});
it("detects login HTML even when content type is misleading", async () => {
	const f = setup("https"); f.files.set("corpus.json", "<!doctype html><html>Access login</html>");
	await expect(f.operations.list.run({}, f.ctx)).rejects.toMatchObject({ code: "refused" });
});
it("sends private tokens as headers only; refuses insecure modes; never renders token values or transport errors", async () => {
	const f = setup("https"), file = join(directory(), "access.json");
	const token = { client_id: "private-client-value", client_secret: "private-secret-value" };
	writeFileSync(file, JSON.stringify(token), { mode: 0o600 });
	f.files.set("corpus.json", JSON.stringify({ ...f.corpus, site: "meta" }));
	const cfg = { "pages.meta.url": "https://fixture.invalid/docs/", "pages.meta.access-token-file": file };
	const ctx = context(cfg);
	const result = await f.operations.list.run({ site: "meta" }, ctx);
	expect(f.requests[0]!.init).toMatchObject({ redirect: "manual", headers: { "CF-Access-Client-Id": token.client_id, "CF-Access-Client-Secret": token.client_secret } });
	expect(JSON.stringify(result)).not.toContain(token.client_secret);
	for (const mode of [0o640, 0o604, 0o644]) {
		chmodSync(file, mode);
		await expect(f.operations.list.run({ site: "meta" }, ctx)).rejects.toMatchObject({ code: "refused" });
	}
	chmodSync(file, 0o600);
	const throwing = createNodePagesIO(async () => { throw new Error(JSON.stringify(token)); });
	for (const format of ["text", "json", "jsonl", "toon"]) {
		const out = await cli(["pages", "list", "--site", "meta", "--format", format], throwing, cfg);
		expect(out.code).toBe(1); expect(out.text + out.error).not.toContain(token.client_id); expect(out.text + out.error).not.toContain(token.client_secret);
		const success = await cli(["pages", "list", "--site", "meta", "--format", format], f.io, cfg);
		expect(success.code, success.text + success.error).toBe(0);
		expect(success.text + success.error).not.toContain(token.client_id);
		expect(success.text + success.error).not.toContain(token.client_secret);
	}
	writeFileSync(file, JSON.stringify({ bad: token.client_secret }));
	await expect(f.operations.list.run({ site: "meta" }, ctx)).rejects.toMatchObject({ message: expect.not.stringContaining(token.client_secret) });
});
it.each(["http://unsafe.invalid", "https://user:pass@fixture.invalid/"])("rejects unsafe URLs: %s", async url => {
	const f = setup("https"); await expect(f.operations.list.run({}, context({ "pages.sdk.url": url }))).rejects.toMatchObject({ code: "refused" }); expect(f.requests).toHaveLength(0);
});
it("bounds streamed responses and total lazy search body reads", async () => {
	const f = setup("https");
	const large = "spell" + "x".repeat(1024 * 1024 - 5);
	f.corpus.pages = Array.from({ length: 10 }, (_, i) => ({ ...f.corpus.pages[0]!, path: `p${i}`, source: `p${i}.md`, raw: `raw/p${i}.md`, sha256: sha256(large) }));
	f.files.set("corpus.json", JSON.stringify(f.corpus)); for (const p of f.corpus.pages) f.files.set(p.raw, large);
	expect(await f.operations.search.run({ query: "spell" }, f.ctx)).toMatchObject({ kind: "ok", value: { truncated: true, bytes: MAX_SEARCH_BYTES } });
	expect(f.requests.filter(r => r.url.includes("/raw/"))).toHaveLength(8);
	const oversized = createNodePagesIO(async () => new Response("x".repeat(200)));
	await expect(oversized.fetch("https://fixture.invalid/", {}, 100, f.ctx.signal)).rejects.toMatchObject({ code: "limit" });
	f.requests.splice(0); f.files.set(f.corpus.pages[0]!.raw, large + "x");
	expect(await f.operations.search.run({ query: "spell", all: true }, f.ctx)).toMatchObject({ kind: "ok", value: { truncated: true } });
	expect(f.requests).toHaveLength(2); // A limit stops the entire invocation, including later sites.
});
it.each(["text", "json", "jsonl", "toon"])("renders every verb in %s with schema-derived flags", async format => {
	const f = fixture();
	for (const args of [["list"], ["search", "spell"], ["read", "sdk:guide-0"], ["status", "--site", "sdk"]]) {
		const result = await cli(["pages", ...args, "--checkout", f.root, "--format", format]);
		expect(result.code, result.text + result.error).toBe(0);
		if (format === "text" && args[0] === "read") expect(result.text).toBe(raw);
		else if (format === "json" || format === "jsonl") expect(JSON.parse(result.text)).toMatchObject({ kind: `pages_${args[0]}` });
		else expect(result.text).toContain(args[0] === "read" ? "Café" : "sdk");
	}
});
it("documents docs versus pages in both help texts and declares all site config keys", async () => {
	for (const args of [["help", "pages"], ["help", "docs"]]) {
		const result = await cli(args);
		expect(result.code).toBe(0);
		expect(result.text + result.error).toContain("packaged corpus of the installed version, for authors and players");
		expect(result.text + result.error).toContain("state of main of each repository, for agents working on it");
	}
	const plugin = createPagesPlugin();
	for (const s of sites) expect(plugin.configKeys?.some(k => k.name === `pages.${s.id}.url`)).toBe(true);
});
it("refuses oversized checkout pages and reports CLI integrity failure without a body", async () => {
	const f = fixture(), path = join(f.root, f.corpus.pages[0]!.raw);
	writeFileSync(path, "x".repeat(1024 * 1024 + 1));
	await expect(createPagesOperations(createNodePagesIO()).read.run({ page: "sdk:guide-0", checkout: f.root }, context())).rejects.toMatchObject({ code: "limit" });
	writeFileSync(path, "tampered-body-must-not-be-returned");
	const result = await cli(["pages", "read", "sdk:guide-0", "--checkout", f.root, "--format", "json"]);
	expect(result.code).toBe(1); expect(result.text).toContain("SHA-256 mismatch"); expect(result.text).not.toContain("tampered-body");
});
it("does not require a remote Access token for an explicitly selected local private build", async () => {
	const f = fixture(); writeFileSync(join(f.root, "corpus.json"), JSON.stringify({ ...f.corpus, site: "meta" }));
	expect(await createPagesOperations(createNodePagesIO()).list.run({ site: "meta", checkout: f.root }, context())).toMatchObject({ kind: "ok", value: { site: "meta" } });
});
it("loads the shipped plugin through its package export", async () => {
	const plugin = await import("@spellkave/cli/pages");
	expect(plugin.default.root.name).toBe("pages"); expect(plugin.default.root.children.map(c => c.name)).toEqual(["list", "search", "read", "status"]);
});
it("propagates cancellation instead of reporting a successful status with site failures", async () => {
	const f = fixture(), controller = new AbortController();
	const io = createNodePagesIO(async () => { controller.abort(); throw new Error("aborted transport"); });
	await expect(createPagesOperations(io).status.run({}, { ...context(), signal: controller.signal })).rejects.toMatchObject({ reason: "aborted" });
	expect(f.requests).toHaveLength(0);
});
it.each(["tested", "origin"])("ranks the existing SDK %s evidence label ahead of unverified pages at equal score", async quality => {
	const f = setup("https"); f.corpus.pages[1]!.quality = quality; f.files.set("corpus.json", JSON.stringify(f.corpus));
	const result = await f.operations.search.run({ query: "spell" }, f.ctx);
	expect(result.kind === "ok" && result.value.hits[0]).toMatchObject({ id: "sdk:guide-1", quality });
});
