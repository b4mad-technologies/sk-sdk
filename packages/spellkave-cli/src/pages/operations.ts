import { Type, type Static, type TSchema } from "typebox";
import { Check } from "typebox/value";
import { isOperationError, defineOperation, OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";

export const sites = [
	{ id: "sdk", public: true }, { id: "content", public: true },
	{ id: "sites", public: true }, { id: "games", public: true },
	{ id: "server", public: false }, { id: "npc-host", public: false },
	{ id: "operations", public: false }, { id: "meta", public: false },
] as const;
export const PAGES_HELP = "Read the state of main of each repository, for agents working on it. sk docs reads the packaged corpus of the installed version, for authors and players.";
export const MAX_CORPUS_BYTES = 2 * 1024 * 1024;
export const MAX_PAGE_BYTES = 1024 * 1024;
export const MAX_SEARCH_BYTES = 8 * 1024 * 1024;
const PageSchema = Type.Object({
	path: Type.String(), source: Type.String(), raw: Type.String(), group: Type.String(),
	title: Type.String(), summary: Type.String(), kind: Type.String(), audience: Type.Array(Type.String()),
	quality: Type.String(), tags: Type.Array(Type.String()), generated: Type.Boolean(), updated: Type.Union([Type.String(), Type.Null()]),
	sha256: Type.String({ pattern: "^[a-fA-F0-9]{64}$" }),
});
const CorpusSchema = Type.Object({ site: Type.String(), repository: Type.String(),
	revision: Type.String({ pattern: "^[a-fA-F0-9]{40}$" }),
	built: Type.String({ pattern: "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?Z$" }), pages: Type.Array(PageSchema),
});
type Page = Static<typeof PageSchema>;
type Corpus = Static<typeof CorpusSchema>;
export class PagesError extends OperationError {
	constructor(readonly code: "refused" | "unreachable" | "invalid_corpus" | "integrity" | "limit" | "missing", message: string, readonly details: { bytesRead?: number; result?: Record<string, unknown> } = {}) {
		super(code === "refused" || code === "missing" ? "configuration" : "connection", message);
	}
}
/** Byte-preserving transport ports. Adapters must bound reads before buffering them. */
export interface PagesIO {
	configuredPath(value: string, source: string, host: OperationContext["host"]): string;
	read(root: string, path: string, limit: number, signal: AbortSignal): Promise<Uint8Array>;
	fetch(url: string, headers: Readonly<Record<string, string>>, limit: number, signal: AbortSignal): Promise<{
		status: number; contentType: string; bytes: Uint8Array;
	}>;
	sha256(bytes: Uint8Array): string;
}
const common = {
	site: Type.Optional(Type.String({ description: "Site id (default sdk; status defaults to every site)." })),
	checkout: Type.Optional(Type.String({ description: "Built output directory containing corpus.json and raw/; requires one site." })),
};
function fail(code: ConstructorParameters<typeof PagesError>[0], message: string, details?: ConstructorParameters<typeof PagesError>[2]): never { throw new PagesError(code, message, details); }
function selected(site?: string) {
	const found = sites.find(s => s.id === (site ?? "sdk"));
	if (!found) fail("refused", "Unknown pages site; choose a configured site id from sk help config.");
	return found;
}
/** Reject URLs, traversal and encoded path separators before either transport sees a corpus path. */
export function safePath(path: string): string {
	if (!path || path.startsWith("/") || /[\\%?#:\x00-\x1f]/.test(path) || path.split("/").some(p => !p || p === "." || p === "..")) {
		fail("invalid_corpus", "Unsafe relative path in pages corpus.");
	}
	return path;
}
function siteUrl(value: string): URL {
	let url: URL;
	try { url = new URL(value); } catch { return fail("refused", "Pages site URL must be HTTPS."); }
	if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) fail("refused", "Pages site URL must be HTTPS without credentials, query or fragment.");
	if (!url.pathname.endsWith("/")) url.pathname += "/";
	return url;
}
export function createPagesOperations(io: PagesIO) {
	async function open(id: string, checkout: string | undefined, ctx: OperationContext, budget?: { bytes: number }) {
		const site = selected(id), key = `pages.${id}`;
		const config = (suffix: string) => ctx.config[`${key}.${suffix}`]?.value;
		const path = (suffix: string) => {
			const entry = ctx.config[`${key}.${suffix}`];
			return entry?.value === undefined ? undefined : io.configuredPath(entry.value, entry.source, ctx.host);
		};
		const root = checkout === undefined ? path("checkout") : io.configuredPath(checkout, "flag", ctx.host);
		if (!root && !site.public) {
			const entry = ctx.config[`${key}.url`];
			if (entry?.value !== undefined && entry.source !== "global") fail("refused", `Private pages site ${id} refused: ${key}.url must come from global user config; project overrides are refused.`);
		}
		const url = root ? undefined : siteUrl(config("url") ?? `https://${id}.docs.spellkave.com/`);
		const headers: Record<string, string> = {};
		if (!root && !site.public) {
			const clientId = ctx.host.env.CF_ACCESS_CLIENT_ID, clientSecret = ctx.host.env.CF_ACCESS_CLIENT_SECRET;
			if (!clientId || !clientSecret || /[\r\n]/.test(clientId + clientSecret)) fail("refused", `Private pages site ${id} refused: CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET must both be set to valid header values by the operator.`);
			headers["CF-Access-Client-Id"] = clientId;
			headers["CF-Access-Client-Secret"] = clientSecret;
		}
		async function load(path: string, limit: number): Promise<Uint8Array> {
			safePath(path);
			let bytes: Uint8Array;
			if (root) bytes = await io.read(root, path, limit, ctx.signal);
			else {
				let response: Awaited<ReturnType<PagesIO["fetch"]>>;
				try { response = await io.fetch(new URL(path, url).href, headers, limit, ctx.signal); }
				catch (error) {
					if (error instanceof PagesError || ctx.signal.aborted) throw error;
					return fail("unreachable", `Pages site ${id} is unreachable.`);
				}
				// Never follow a redirect with Access headers, including hostname migrations.
				if ((response.status >= 300 && response.status < 400) || response.status === 401 || response.status === 403 || /text\/html/i.test(response.contentType) || (path === "corpus.json" && /^\s*(?:<!doctype\s+html|<html\b)/i.test(new TextDecoder().decode(response.bytes.subarray(0, 512))))) {
					fail("refused", `Pages site ${id} refused: Access redirect, login HTML or authorization failure; check its configured URL and operator credentials.`);
				}
				if (response.status !== 200) fail("unreachable", `Pages site ${id}: HTTP ${response.status}.`);
				bytes = response.bytes;
			}
			if (bytes.byteLength > limit) fail("limit", `Pages site ${id}: byte limit exceeded.`, { bytesRead: bytes.byteLength });
			return bytes;
		}
		let corpus: Corpus;
		try { const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await load("corpus.json", MAX_CORPUS_BYTES)));
			if (!Check(CorpusSchema, data) || !Number.isFinite(Date.parse(data.built))) fail("invalid_corpus", `Pages site ${id}: invalid corpus contract.`);
			if (data.site !== id) fail("invalid_corpus", `Pages site ${id}: corpus site does not match the requested site.`);
			corpus = data;
		} catch (error) {
			if (ctx.signal.aborted) throw new OperationError("aborted", "Pages request aborted.");
			if (isOperationError(error)) throw error;
			return fail("invalid_corpus", `Pages site ${id}: invalid corpus JSON.`);
		}
		const paths = new Set<string>();
		for (const page of corpus.pages) {
			safePath(page.source);
			if (page.raw.replace(/^\//, "") !== `raw/${page.source}`) fail("invalid_corpus", `Pages site ${id}: raw path must match source.`);
			safePath(page.raw.replace(/^\//, ""));
			if (!page.path || /[\x00-\x1f]/.test(page.path) || paths.has(page.path)) fail("invalid_corpus", `Pages site ${id}: invalid or duplicate page path.`);
			paths.add(page.path);
		}
		return { corpus, async body(page: Page, limit = MAX_PAGE_BYTES) {
			const allowance = Math.min(MAX_PAGE_BYTES, limit);
			let bytes: Uint8Array;
			try { bytes = await load(page.raw.replace(/^\//, ""), allowance); }
			catch (error) {
				if (budget && error instanceof PagesError && error.code === "limit") budget.bytes += Math.min(allowance, error.details.bytesRead ?? allowance);
				throw error;
			}
			if (budget) budget.bytes += bytes.byteLength;
			if (io.sha256(bytes) !== page.sha256.toLowerCase()) fail("integrity", `Pages site ${id}: SHA-256 mismatch; refusing ${page.path}.`);
			let markdown: string;
			try { markdown = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
			catch { return fail("integrity", `Pages site ${id}: raw page is not UTF-8.`); }
			return { markdown, bytes: bytes.byteLength };
		} };
	}
	function operation<P extends TSchema, V>(name: string, description: string, parameters: P, run: (params: Static<P>, ctx: OperationContext) => Promise<V>) {
		return defineOperation({ name, description, world: "none", parameters, async run(params, ctx) {
			try { return { kind: "ok", value: await run(params, ctx) }; }
			catch (error) {
				if (ctx.signal.aborted) throw new OperationError("aborted", "Pages request aborted.");
				if (error instanceof PagesError) throw error;
				// Neither arbitrary transport errors nor file contents may disclose tokens.
				throw new OperationError("connection", "Pages request failed.");
			}
		} });
	}
	const row = (site: string, page: Page) => ({ id: `${site}:${page.path}`, site, path: page.path, title: page.title, group: page.group, kind: page.kind, quality: page.quality });
	return {
		list: operation("list", "List current repository pages; optionally filter group, kind and quality.", Type.Object({ ...common,
			group: Type.Optional(Type.String()), kind: Type.Optional(Type.String()), quality: Type.Optional(Type.String()),
		}, { additionalProperties: false }), async (params, ctx) => {
			const id = selected(params.site).id, { corpus } = await open(id, params.checkout, ctx);
			return { site: id, revision: corpus.revision, pages: corpus.pages.filter(p => (!params.group || p.group === params.group) && (!params.kind || p.kind === params.kind) && (!params.quality || p.quality === params.quality)).map(p => row(id, p)) };
		}),
		read: operation("read", "Read raw Markdown with front matter; refuse a SHA-256 mismatch.", Type.Object({
			page: Type.String({ description: "Exact site:path from pages list." }), checkout: common.checkout,
		}, { additionalProperties: false }), async (params, ctx) => {
			const colon = params.page.indexOf(":"), id = params.page.slice(0, colon), path = params.page.slice(colon + 1);
			if (colon < 1 || !path) fail("missing", "Read needs site:path from pages list.");
			const { corpus, body } = await open(id, params.checkout, ctx), page = corpus.pages.find(p => p.path === path) ?? corpus.pages.find(p => p.path === `/${path}`);
			if (!page) fail("missing", `Pages site ${id}: page not found.`);
			return { page: row(id, page), revision: corpus.revision, sha256: page.sha256, markdown: (await body(page)).markdown };
		}),
		search: operation("search", "Search title, summary, tags and raw body; verified pages rank first at equal score. Bounded to 8 MiB of raw pages per invocation.", Type.Object({ ...common,
			query: Type.String({ minLength: 1 }), all: Type.Optional(Type.Boolean({ description: "Search every site, reporting refused or unreachable sites." })),
		}, { additionalProperties: false }), async (params, ctx) => {
			if (params.all && (params.site || params.checkout)) fail("refused", "--all cannot be combined with --site or --checkout.");
			const terms = params.query.toLowerCase().split(/\s+/).filter(Boolean);
			if (!terms.length) fail("refused", "Search query must contain a word.");
			const hits: (ReturnType<typeof row> & { score: number; summary: string; tags: string[] })[] = [];
			const errors: { site: string; code: string; message: string }[] = [];
			const skipped: { id: string; code: string; message: string }[] = [];
			const budget = { bytes: 0 };
			let truncated = false, succeeded = 0;
			for (const site of params.all ? sites : [selected(params.site)]) {
				try {
					const { corpus, body } = await open(site.id, params.checkout, ctx, budget);
					for (const page of corpus.pages) {
						if (budget.bytes >= MAX_SEARCH_BYTES) { truncated = true; break; }
						let raw: Awaited<ReturnType<typeof body>>;
						try { raw = await body(page, MAX_SEARCH_BYTES - budget.bytes); }
						catch (error) {
							if (error instanceof PagesError && error.code === "limit") {
								truncated = true;
								skipped.push({ id: `${site.id}:${page.path}`, code: error.code, message: error.message });
								continue;
							}
							throw error;
						}
						const score = terms.reduce((n, term) => n + (page.title.toLowerCase().includes(term) ? 8 : 0) + (page.summary.toLowerCase().includes(term) ? 4 : 0) + (page.tags.some(t => t.toLowerCase().includes(term)) ? 2 : 0) + (raw.markdown.toLowerCase().includes(term) ? 1 : 0), 0);
						if (score) hits.push({ ...row(site.id, page), score, summary: page.summary, tags: page.tags });
					}
					succeeded++;
				} catch (error) {
					if (!params.all || !(error instanceof PagesError)) throw error;
					errors.push({ site: site.id, code: error.code, message: error.message });
				}
				if (budget.bytes >= MAX_SEARCH_BYTES) {
					if (params.all && site.id !== sites.at(-1)!.id) truncated = true;
					break;
				}
			}
			const qualityRank = (quality: string) => quality === "verified" ? 2 : quality === "tested" || quality === "origin" ? 1 : 0;
			hits.sort((a, b) => b.score - a.score || qualityRank(b.quality) - qualityRank(a.quality) || a.id.localeCompare(b.id));
			const value = { hits, errors, skipped, bytes: budget.bytes, truncated };
			if (!succeeded) fail(errors.every(error => error.code === "refused" || error.code === "missing") ? "refused" : "unreachable", "No pages site succeeded.", { result: value });
			return value;
		}),
		status: operation("status", "Show revision, build time, quality counts and reachability (corpus only).", Type.Object(common, { additionalProperties: false }), async (params, ctx) => {
			if (params.checkout && !params.site) fail("refused", "--checkout requires --site for status.");
			const results = [];
			for (const site of params.site ? [selected(params.site)] : sites) {
				try {
					const { corpus } = await open(site.id, params.checkout, ctx), counts: Record<string, number> = Object.create(null);
					for (const page of corpus.pages) counts[page.quality] = (counts[page.quality] ?? 0) + 1;
					results.push({ site: site.id, reachability: "reachable", revision: corpus.revision, built: corpus.built, pages: corpus.pages.length, quality: counts });
				} catch (error) {
					if (!(error instanceof PagesError)) throw error;
					results.push({ site: site.id, reachability: error.code === "refused" ? "refused" : "unreachable", code: error.code, message: error.message });
				}
			}
			if (!results.some(site => site.reachability === "reachable")) fail(results.every(site => "code" in site && (site.code === "refused" || site.code === "missing")) ? "refused" : "unreachable", "No pages site succeeded.", { result: { sites: results } });
			return { sites: results };
		}),
	};
}
