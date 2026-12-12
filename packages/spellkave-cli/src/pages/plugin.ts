import { Type } from "typebox";
import { defineGroup, definePlugin, operationVerb, projectOperationCli, type SkContext, type OutputSink } from "@spellkave/cli-plugin";
import { createPagesOperations, PAGES_HELP, PagesError, sites, type PagesIO } from "./operations.ts";
import { createNodePagesIO } from "./node.ts";

/** Terminal text may contain Markdown but never terminal control instructions. */
function terminalText(text: string): string { return text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ""); }
function cleanRecord(record: Record<string, unknown>): Record<string, unknown> {
	const clean = (value: unknown): unknown => typeof value === "string" ? terminalText(value)
		: Array.isArray(value) ? value.map(clean)
		: value !== null && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [terminalText(key), clean(item)])) : value;
	return clean(record) as Record<string, unknown>;
}
function raw(out: OutputSink, text: string) {
	const safe = terminalText(text);
	if (out.rawHuman) out.rawHuman(safe); else out.hint(safe);
}
function renderError(name: string) {
	return async (error: unknown, ctx: SkContext) => {
		const out: OutputSink = ctx.out.format === "human" ? { ...ctx.out,
			record: record => ctx.out.record(cleanRecord(record)), err: text => ctx.out.err(terminalText(text)), hint: text => ctx.out.hint(terminalText(text)),
		} : ctx.out;
		if (error instanceof PagesError && error.details.record) { out.record({ ...error.details.record, message: error.message }); return; }
		await projectOperationCli({ name }, { ...ctx, out }, Promise.reject(error));
	};
}

/** Same operation descriptors for any host; this adapter supplies only CLI rendering. */
export function createPagesPlugin(io: PagesIO = createNodePagesIO()) {
	const operations = createPagesOperations(io);
	return definePlugin({
		package: "@spellkave/cli/pages",
		configKeys: sites.flatMap(site => [
			{ name: `pages.${site.id}.url`, description: `HTTPS built docs URL for ${site.id}; overrides https://${site.id}.docs.spellkave.com/.${site.public ? "" : " Global user config only; project overrides are refused."}`, schema: Type.String() },
			{ name: `pages.${site.id}.checkout`, description: `Local built output for ${site.id} (corpus.json and raw/); overrides URL. Relative to the config file directory.`, schema: Type.String() },
			...(!site.public ? [{ name: `pages.${site.id}.access-token-file`, description: `Private JSON service-token file for ${site.id}; owner decides its location. Global user config only; project overrides are refused. No credentials in config or argv.`, schema: Type.String() }] : []),
		]),
		root: defineGroup({ name: "pages", description: PAGES_HELP, children: [
			operationVerb(operations.list, { renderError: renderError("list"), render(outcome, ctx) {
				if (outcome.kind !== "ok") return;
				if (ctx.out.format !== "human") { ctx.out.record({ kind: "pages_list", ...outcome.value }); return; }
				raw(ctx.out, outcome.value.pages.map(p => `${p.id} | ${p.title} | ${p.group} | ${p.kind} | ${p.quality}`).join("\n"));
			} }),
			operationVerb(operations.search, { renderError: renderError("search"), positionals: ["query"], render(outcome, ctx) {
				if (outcome.kind !== "ok") return;
				if (ctx.out.format !== "human") { ctx.out.record({ kind: "pages_search", ...outcome.value }); return; }
				raw(ctx.out, outcome.value.hits.map(p => `${p.id} | ${p.title} | ${p.quality} | ${p.score}\n${p.summary}`).join("\n"));
				for (const error of outcome.value.errors) ctx.out.err(terminalText(`${error.site}: ${error.message}`));
				for (const page of outcome.value.skipped) ctx.out.err(terminalText(`${page.id}: ${page.message}`));
				if (outcome.value.truncated) ctx.out.err("Search skipped raw pages or reached its byte limit.");
			} }),
			operationVerb(operations.read, { renderError: renderError("read"), positionals: ["page"], render(outcome, ctx) {
				if (outcome.kind !== "ok") return;
				if (ctx.out.format === "human") raw(ctx.out, outcome.value.markdown);
				else ctx.out.record({ kind: "pages_read", ...outcome.value });
			} }),
			operationVerb(operations.status, { renderError: renderError("status"), render(outcome, ctx) {
				if (outcome.kind !== "ok") return;
				if (ctx.out.format !== "human") { ctx.out.record({ kind: "pages_status", ...outcome.value }); return; }
				raw(ctx.out, outcome.value.sites.map(s => "revision" in s
					? `${s.site} | ${s.reachability} | ${s.revision} | ${s.built} | ${JSON.stringify(s.quality)}`
					: `${s.site} | ${s.reachability} | ${s.message}`).join("\n"));
			} }),
		] }),
	});
}
export default createPagesPlugin();
