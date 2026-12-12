import { Type } from "typebox";
import { defineGroup, definePlugin, operationVerb, type OutputSink } from "@spellkave/cli-plugin";
import { createPagesOperations, PAGES_HELP, sites, type PagesIO } from "./operations.ts";
import { createNodePagesIO } from "./node.ts";

function raw(out: OutputSink, text: string) {
	if (out.rawHuman) out.rawHuman(text); else out.hint(text);
}

/** Same operation descriptors for any host; this adapter supplies only CLI rendering. */
export function createPagesPlugin(io: PagesIO = createNodePagesIO()) {
	const operations = createPagesOperations(io);
	return definePlugin({
		package: "@spellkave/cli/pages",
		configKeys: sites.flatMap(site => [
			{ name: `pages.${site.id}.url`, description: `HTTPS built docs URL for ${site.id}; overrides https://${site.id}.docs.spellkave.com/.`, schema: Type.String() },
			{ name: `pages.${site.id}.checkout`, description: `Local built output for ${site.id} (corpus.json and raw/); overrides URL.`, schema: Type.String() },
			...(!site.public ? [{ name: `pages.${site.id}.access-token-file`, description: `Private JSON service-token file for ${site.id}; owner decides its location. No credentials in config or argv.`, schema: Type.String() }] : []),
		]),
		root: defineGroup({ name: "pages", description: PAGES_HELP, children: [
			operationVerb(operations.list, { render(outcome, ctx) {
				if (outcome.kind !== "ok") return;
				if (ctx.out.format !== "human") { ctx.out.record({ kind: "pages_list", ...outcome.value }); return; }
				raw(ctx.out, outcome.value.pages.map(p => `${p.id} | ${p.title} | ${p.group} | ${p.kind} | ${p.quality}`).join("\n"));
			} }),
			operationVerb(operations.search, { positionals: ["query"], render(outcome, ctx) {
				if (outcome.kind !== "ok") return;
				if (ctx.out.format !== "human") { ctx.out.record({ kind: "pages_search", ...outcome.value }); return; }
				raw(ctx.out, outcome.value.hits.map(p => `${p.id} | ${p.title} | ${p.quality} | ${p.score}\n${p.summary}`).join("\n"));
				for (const error of outcome.value.errors) ctx.out.err(`${error.site}: ${error.message}`);
				if (outcome.value.truncated) ctx.out.err("Search truncated at the raw-page byte limit.");
			} }),
			operationVerb(operations.read, { positionals: ["page"], render(outcome, ctx) {
				if (outcome.kind !== "ok") return;
				if (ctx.out.format === "human") raw(ctx.out, outcome.value.markdown);
				else ctx.out.record({ kind: "pages_read", ...outcome.value });
			} }),
			operationVerb(operations.status, { render(outcome, ctx) {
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
