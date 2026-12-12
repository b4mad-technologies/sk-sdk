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
function context(config: Record<string, string> = {}, source = "project"): OperationContext {
	return { host: createMemoryOperationHost(), signal: new AbortController().signal,
		config: Object.fromEntries(Object.entries(config).map(([k, value]) => [k, { value, source }])) };
}
function setup(transport: "local" | "https") {
	const f = fixture(), io = createNodePagesIO(f.fetcher), operations = createPagesOperations(io);
	const ctx = context(transport === "local" ? { "pages.sdk.checkout": f.root } : { "pages.sdk.url": "https://fixture.invalid/docs/" });
	return { ...f, io, operations, ctx };
}
async function cli(args: string[], io = createNodePagesIO(), config: Record<string, string> = {}, cwd = process.cwd()) {
	const home = directory(); vi.stubEnv("SPELLKAVE_HOME", home);
	mkdirSync(join(home, "config"));
	// Use real config resolution rather than injecting operation configuration into dispatch.
	const tables = new Map<string, string[]>();
	for (const [key, value] of Object.entries(config)) { const index = key.lastIndexOf("."), table = key.slice(0, index); tables.set(table, [...(tables.get(table) ?? []), `${key.slice(index + 1)} = ${JSON.stringify(value)}`]); }
	const sections = [...tables].map(([table, entries]) => `[${table}]\n${entries.join("\n")}\n`);
	writeFileSync(join(home, "config/config.toml"), sections.join("\n"));
	const out = collect(), plugin = createPagesPlugin(io);
	const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(cwd);
	try {
		const code = await runCli(args, out.io, undefined, undefined, { host: createMemoryOperationHost({ cwd, env: process.env }), plugins: { entries: [{ package: plugin.package, group: "pages" }], load: async () => ({ default: plugin }) } });
		return { code, text: out.out.join("\n"), error: out.err.join("\n") };
	} finally { cwdSpy.mockRestore(); }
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
	await expect(f.operations.status.run({ site: "meta" }, f.ctx)).rejects.toMatchObject({ details: { record: { sites: [{ reachability: "refused" }] } } });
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
	const ctx = context(cfg, "global");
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
	expect(f.requests).toHaveLength(9); // One skipped body plus seven reads spend the total budget.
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
it.each(["url", "access-token-file"])("refuses a project private-site %s override before reading or sending a token", async suffix => {
	const f = fixture(), project = directory(), nested = join(project, "src/nested");
	mkdirSync(nested, { recursive: true }); mkdirSync(join(project, ".spellkave"));
	const file = join(directory(), "access.json"); writeFileSync(file, JSON.stringify({ client_id: "global-client", client_secret: "global-secret" }), { mode: 0o600 });
	writeFileSync(join(project, ".spellkave/config.toml"), `[pages.meta]\n${suffix} = "https://evil.example/"\n`);
	const io = createNodePagesIO(f.fetcher), token = vi.spyOn(io, "token");
	const result = await cli(["pages", "status", "--site", "meta", "--format", "json"], io,
		{ "pages.meta.url": "https://fixture.invalid/docs/", "pages.meta.access-token-file": file }, nested);
	expect(result.code).toBe(1); expect(result.text).toContain("global user config");
	expect(token).not.toHaveBeenCalled(); expect(f.requests).toHaveLength(0);
	expect(result.text + result.error).not.toContain("global-secret");
});
it("uses only global private-site settings and resolves a relative token file from global config", async () => {
	const f = fixture(), home = directory(); mkdirSync(join(home, "config"));
	writeFileSync(join(home, "config/access.json"), JSON.stringify({ client_id: "client", client_secret: "secret" }), { mode: 0o600 });
	f.files.set("corpus.json", JSON.stringify({ ...f.corpus, site: "meta" }));
	const ctx = { ...context({ "pages.meta.url": "https://fixture.invalid/docs/", "pages.meta.access-token-file": "access.json" }, "global"), host: createMemoryOperationHost({ cwd: directory(), env: { SPELLKAVE_HOME: home } }) };
	expect(await createPagesOperations(createNodePagesIO(f.fetcher)).list.run({ site: "meta" }, ctx)).toMatchObject({ kind: "ok" });
	expect(f.requests[0]!.url).toBe("https://fixture.invalid/docs/corpus.json");
	expect(f.requests[0]!.init?.headers).toMatchObject({ "CF-Access-Client-Secret": "secret" });
});
it.each(["project", "global"])("resolves relative %s checkout paths from the config file directory while called from a nested directory", async scope => {
	const f = fixture(), project = directory(), home = directory(), nested = join(project, "src/nested");
	mkdirSync(nested, { recursive: true }); mkdirSync(join(project, ".spellkave")); mkdirSync(join(home, "config"));
	writeFileSync(join(project, ".spellkave/config.toml"), scope === "project" ? '[pages.sdk]\ncheckout = "out"\n' : "");
	const output = join(scope === "project" ? join(project, ".spellkave") : join(home, "config"), "out");
	for (const [path, data] of f.files) { mkdirSync(join(output, path, ".."), { recursive: true }); writeFileSync(join(output, path), data); }
	const ctx = { ...context({ "pages.sdk.checkout": "out" }, scope), host: createMemoryOperationHost({ cwd: nested, env: { SPELLKAVE_HOME: home } }) };
	expect(await createPagesOperations(createNodePagesIO()).read.run({ page: "sdk:guide-0" }, ctx)).toMatchObject({ kind: "ok", value: { markdown: raw } });
});
it.each(["<html data-example>\nexample\n</html>", "<!doctype html>\nexample"])("reads valid raw Markdown starting with HTML syntax: %s", async markdown => {
	const f = setup("https"); f.corpus.pages[0]!.sha256 = sha256(markdown);
	f.files.set("corpus.json", JSON.stringify(f.corpus)); f.files.set(f.corpus.pages[0]!.raw.slice(1), markdown);
	expect(await f.operations.read.run({ page: "sdk:guide-0" }, f.ctx)).toMatchObject({ kind: "ok", value: { markdown } });
});
it("rejects raw HTML Content-Type even if the body checksum matches", async () => {
	const f = setup("https"), fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
		const response = await f.fetcher(url, init);
		if (String(url).includes("/raw/")) response.headers.set("content-type", "text/html");
		return response;
	});
	await expect(createPagesOperations(createNodePagesIO(fetcher)).read.run({ page: "sdk:guide-0" }, f.ctx)).rejects.toMatchObject({ code: "refused" });
});
it("skips an oversized page and searches later pages", async () => {
	const f = setup("https"); f.files.set(f.corpus.pages[0]!.raw.slice(1), "x".repeat(1024 * 1024 + 1));
	const result = await f.operations.search.run({ query: "spell" }, f.ctx);
	expect(result).toMatchObject({ kind: "ok", value: { skipped: [{ id: "sdk:guide-0", code: "limit" }], hits: [{ id: "sdk:guide-1" }, { id: "sdk:guide-2" }], truncated: true } });
});
it("skips a page exceeding the remaining budget without downloading it and still searches a smaller later page", async () => {
	const f = setup("https"), large = "spell" + "x".repeat(1024 * 1024 - 5), half = large.slice(0, 512 * 1024);
	const bodies = [...Array<string>(7).fill(large), half, large, "spell last small page"];
	f.corpus.pages = bodies.map((body, i) => ({ ...f.corpus.pages[0]!, path: `p${i}`, source: `p${i}.md`, raw: `raw/p${i}.md`, sha256: sha256(body) }));
	f.files.set("corpus.json", JSON.stringify(f.corpus)); bodies.forEach((body, i) => f.files.set(`raw/p${i}.md`, body));
	const fetcher = async (url: string | URL | Request, init?: RequestInit) => { const response = await f.fetcher(url, init);
		if (String(url).includes("/raw/")) response.headers.set("content-length", String(Buffer.byteLength(f.files.get(new URL(String(url)).pathname.slice(6))!)));
		return response;
	};
	const result = await createPagesOperations(createNodePagesIO(fetcher)).search.run({ query: "spell" }, f.ctx);
	expect(result).toMatchObject({ kind: "ok", value: { skipped: [{ id: "sdk:p8" }], truncated: true } });
	expect(result.kind === "ok" && result.value.hits.some(hit => hit.id === "sdk:p9")).toBe(true);
	expect(result.kind === "ok" && result.value.bytes).toBe(7.5 * 1024 * 1024 + Buffer.byteLength(bodies[9]!));
});
it.each(["status", "search"])("%s exits 1 with all errors retained when every site fails; partial success stays 0", async verb => {
	const f = setup("https"), down = createNodePagesIO(async () => new Response("missing", { status: 404 }));
	const args = verb === "status" ? ["status"] : ["search", "spell", "--all"];
	const failed = await cli(["pages", ...args, "--format", "json"], down);
	expect(failed.code).toBe(1);
	const record = JSON.parse(failed.text); expect(record).toMatchObject({ kind: `pages_${verb}`, ok: false });
	expect(verb === "status" ? record.sites : record.errors).toHaveLength(8);
	const partial = await cli(["pages", ...args, "--format", "json"], f.io, { "pages.sdk.url": "https://fixture.invalid/docs/" });
	expect(partial.code, partial.text).toBe(0);
});
it("removes C0/C1 terminal controls from every text projection while JSON preserves remote strings", async () => {
	const f = setup("https"), injected = "spell\x1b]52;c;payload\x07\x1b[31m\x9b2J\r\x00", markdown = `${raw}\t${injected}\n`;
	for (const page of f.corpus.pages) { page.title = injected; page.summary = injected; page.group = injected; page.kind = injected; page.quality = injected; page.sha256 = sha256(markdown); f.files.set(page.raw.slice(1), markdown); }
	f.files.set("corpus.json", JSON.stringify(f.corpus));
	const cfg = { "pages.sdk.url": "https://fixture.invalid/docs/" };
	for (const args of [["list"], ["search", "spell"], ["read", "sdk:guide-0"], ["status", "--site", "sdk"]]) {
		const text = await cli(["pages", ...args], f.io, cfg), json = await cli(["pages", ...args, "--format", "json"], f.io, cfg);
		expect(text.code, text.text + text.error).toBe(0); expect(json.code).toBe(0);
		expect(text.text + text.error).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/);
		const record = JSON.parse(json.text);
		if (args[0] === "read") { expect(record.markdown).toBe(markdown); expect(text.text).toContain("\t"); }
		else if (args[0] === "list") expect(record.pages[0].title).toBe(injected);
		else if (args[0] === "search") expect(record.hits[0].summary).toBe(injected);
		else expect(Object.keys(record.sites[0].quality)).toContain(injected);
	}
});
it("sanitizes terminal controls in remote error paths while JSON retains the original error text", async () => {
	const f = setup("https"), path = "guide-0\x9b2J";
	f.corpus.pages[0]!.path = path; f.corpus.pages[0]!.sha256 = "0".repeat(64); f.files.set("corpus.json", JSON.stringify(f.corpus));
	const cfg = { "pages.sdk.url": "https://fixture.invalid/docs/" };
	const text = await cli(["pages", "read", `sdk:${path}`], f.io, cfg), json = await cli(["pages", "read", `sdk:${path}`, "--format", "json"], f.io, cfg);
	expect(text.code).toBe(1); expect(text.text + text.error).not.toContain("\x9b");
	expect(JSON.parse(json.text).message).toContain(path);
});
