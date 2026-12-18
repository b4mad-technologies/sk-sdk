// Offline host parity: real CLI dispatch, MCP public docs port, and Pi registration.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAuthorFacingBoundTools } from "@spellkave/author-tools";
import { readPublicDocs } from "@spellkave/host/public-docs";
import { registerCallerPiTools, type PiToolDefinition, type CallerPiBinding } from "@spellkave/host/pi-tools";
import { getToolContract } from "@spellkave/tool-contracts";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

// Only these generated hints may differ. Everything else must match byte for byte.
// The CLI alone names its plugin page route; tool-call hosts have no plugin areas.
const CLI_PLUGIN_PAGE_HINT = "A plugin's pages open with sk area <plugin> --page <id>; plain sk lists the plugin areas.";

function toolSyntax(text: string): string {
	return text.split("\n").filter(line => line !== CLI_PLUGIN_PAGE_HINT).map(line => {
		if (!/^(?:Docs in |List group members with |\d+ docs[.,]|\d+ hits for |Reference \(|Sections \(|--full gives |Run sk docs |For world API names,|World API name:|No hits for |\d+ tools by group\.|Page metadata:|_Part )/.test(line)) return line;
		return line
			.replaceAll('sk docs <id>', 'doc "<id>"')
			.replaceAll('--query <text>', 'query')
			.replaceAll('--section', 'section')
			.replaceAll('--full', 'full:true')
			.replaceAll('--meta', 'meta:true')
			.replaceAll('--doc-paths reference', 'doc_paths ["reference"]')
			.replace(/sk docs --doc-paths "([^"]+)"/g, 'doc_paths ["$1"]')
			.replaceAll('--doc-paths', 'doc_paths')
			.replaceAll('Run sk docs to list docs, or sk docs query to search.', 'Call without doc or query to list docs, or pass query to search.')
			.replaceAll('Run sk docs for the index.', 'Call without query for the index.')
			.replace(/sk explain (table|view|reducer)(?: (entity|r_manipulate))?/g,
				(_match, kind, id) => `spellkave_explain kind:"${kind}"${id ? ` id:"${id}"` : ""}`);
	}).join("\n");
}

// Share fixture construction only: each test owns its home, host and Pi lifecycle.
// These tests are sequential because environment stubs affect the whole worker.
const test = it.extend<{ registered: Map<string, PiToolDefinition> }>({
	registered: async ({}, use) => {
		const home = mkdtempSync(join(tmpdir(), "sk-docs-parity-"));
		let closePi: (() => void) | undefined;
		try {
			vi.stubEnv("SPELLKAVE_HOME", home);
			const tools = createAuthorFacingBoundTools({ workspace: { readToml: () => null, writeToml: () => "<memory>" } },
				{ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });
			const registered = new Map<string, PiToolDefinition>();
			const pi = registerCallerPiTools({ registerTool: tool => { registered.set(tool.name, tool); }, setActiveTools: () => {} },
				{ tools: () => tools as ReturnType<CallerPiBinding["tools"]>, close: () => {} }, { role: "AUTHOR" });
			closePi = () => pi.close();
			pi.refresh();
			await use(registered);
		} finally {
			try {
				closePi?.();
			} finally {
				try {
					rmSync(home, { recursive: true, force: true });
				} finally {
					vi.unstubAllEnvs();
				}
			}
		}
	},
});

const cases = [
	...["publisher developer owner", "test production environments"].map(query => ({ params: { query }, args: ["--query", query], hints: ["hosted-world-roles |"] })),
	{ params: { doc: "hosted-world-roles", full: true }, args: ["hosted-world-roles", "--full"], hints: ["technical SpacetimeDB identity", "sk world list", "sk config view", "world_admin", "getAuthoringDoc"] },
	...["multiple accounts", "switch profiles", "login expired"].map(query => ({ params: { query }, args: ["--query", query], hints: ["cli/configure |"] })),
	{ params: { doc: "cli/configure", full: true }, args: ["cli/configure", "--full"], hints: ["owner-login world add example-world --profile owner-world", "player-login world add example-world --profile player-world", "replaced_identity", "remembered last-used profile", "60 seconds", "login.expired"] },
	{ params: { query: "empty scene", limit: 3 }, args: ["--query", "empty scene", "--limit", "3"], hints: ["empty-player-scene |"] },
	{ params: { query: "player sees nothing", limit: 3 }, args: ["--query", "player sees nothing", "--limit", "3"], hints: ["empty-player-scene |"] },
	{ params: { query: "empty actors", limit: 3 }, args: ["--query", "empty actors", "--limit", "3"], hints: ["empty-player-scene |"] },
	{ params: { query: "cannot choose my cell", limit: 3 }, args: ["--query", "cannot choose my cell", "--limit", "3"], hints: ["empty-player-scene |"] },
	{ params: { doc: "empty-player-scene", full: true }, args: ["empty-player-scene", "--full"], hints: ["actor_spatial_locations", "seat held", "CLI 0.7.1 does not provide", "query --source live --kind actors", "actor inventory only", "stop and retain the world", "directly to step 4 without claiming", "Optional first claim when no seat is held"] },
	{ params: { doc: "playable-seats", full: true }, args: ["playable-seats", "--full"], hints: ["without claiming again", "--actor <body-id> scene", "Optional first claim when no seat is held", "missing, unavailable or already claimed, stop"] },
	{ params: { query: "spectator" }, args: ["--query", "spectator"], hints: ["reading-a-world |"] },
	{ params: { query: "read only observer" }, args: ["--query", "read only observer"], hints: ["reading-a-world |"] },
	{ params: { doc: "reading-a-world", meta: true, full: true }, args: ["reading-a-world", "--meta", "--full"], hints: ["Quality: unverified", "Evidence: none", "world_identity_policy", "authored_entities_only", "Independent replay of the released corpus remains pending"] },
	{ params: { query: "door" }, args: ["--query", "door"], hints: ["patterns/operable-door |", " | unverified"] },
	{ params: { doc_paths: ["patterns/operable-door"] }, args: ["--doc-paths", "patterns/operable-door"], hints: ["patterns/operable-door |", " | unverified"] },
	{ params: {}, args: [], hints: ['too many to list. List a group with doc_paths', 'patterns/ |', 'List group members with doc_paths'] },
	{ params: { doc: "client/manifests", meta: true }, args: ["client/manifests", "--meta"], hints: ["Quality:", "Updated:", "Provenance:"] },
	{ params: { doc: "client/changelog", meta: true }, args: ["client/changelog", "--meta"], hints: ["Quality:", "Updated:", "Provenance:", "Unverified:"] },
	{ params: { query: "dm oversight" }, args: ["--query", "dm oversight"], hints: ['Open one with doc "<id>".'] },
	{ params: { doc: "dm-oversight" }, args: ["dm-oversight"], hints: ['Sections (pass one as section):', 'full:true gives the whole page'] },
	{ params: { doc: "dm-oversight", section: "Worked example" }, args: ["dm-oversight", "--section", "Worked example"], hints: ['next: section "Worked example (part 2)"', 'full:true gives all of it'] },
	{ params: { doc: "privileges", meta: true }, args: ["privileges", "--meta"], hints: ["Quality: unverified", "Evidence: none", "Updated:", "Provenance:"] },
	{ params: { doc: "hosted-authoring-guidance", meta: true, full: true }, args: ["hosted-authoring-guidance", "--meta", "--full"], hints: ["Quality: planned", "Evidence: page publication status"] },
	{ params: { doc: "first-world", meta: true }, args: ["first-world", "--meta"], hints: ["Quality: tested", "Evidence:", "Updated:", "Provenance: sk-sdk@"] },
	{ params: { doc: "topics/first-place", meta: true }, args: ["topics/first-place", "--meta"], hints: ["Quality: tested", "Provenance: @spellkave/bindings@", " | docs/client/topics/first-place.md"] },
	{ params: { doc: "manifest-format", meta: true, outline: true }, args: ["manifest-format", "--meta", "--outline"], hints: ["Quality: origin", "Provenance: @spellkave/validate-wasm@", " | docs/manifest-format.md"] },
	{ params: { doc: "dm-oversight", meta: true, section: "Worked example" }, args: ["dm-oversight", "--meta", "--section", "Worked example"], hints: ["Quality:", "Evidence:", "Updated:", "Provenance:"] },
	{ params: { doc: "dm-oversight", full: true }, args: ["dm-oversight", "--full"], hints: [] },
	{ params: { doc: "no-such-doc" }, args: ["no-such-doc"], hints: ['Call without doc or query to list docs, or pass query to search.', 'spellkave_explain kind:"table"'] },
	{ params: { doc: "tool-reference" }, args: ["tool-reference"], hints: ['section "spellkave_define_session"; full:true'] },
	{ params: { query: "r_manipulate" }, args: ["--query", "r_manipulate"], hints: ['client/reference/reducers/r-manipulate |'] },
	{ params: { query: "zzzz-no-hits-zzzz" }, args: ["--query", "zzzz-no-hits-zzzz"], hints: ['Call without query for the index.'] },
];

for (const { params, args, hints } of cases) {
	test(`serves identical CLI, MCP and Pi docs for ${JSON.stringify(args)}`, async ({ registered }) => {
		const mcp = readPublicDocs(params);
		const result = await registered.get("spellkave_docs")!.execute("docs-parity", params);
		expect(result.content).toEqual(mcp.content);
		expect(result.details).toEqual(mcp.structuredContent);
		const details = result.details as { doc?: unknown; metadata?: Record<string, unknown> };
		if (details.doc) {
			expect(details.metadata).toMatchObject({
				quality: expect.stringMatching(/^(tested|origin|unverified|historical|planned)$/),
				quality_evidence: expect.any(Array),
				provenance: { package: expect.any(String), version: expect.any(String), path: expect.any(String) },
			});
		}
		const text = mcp.content.map(block => block.type === "text" ? block.text : "").join("\n");
		const cli = collect();
		expect(await runCli(["--no-target", "docs", ...args], cli.io)).toBe(mcp.isError ? 2 : 0);
		let cliText = cli.out.join("\n");
		// The CLI renderer decorates refusals before printing canonical tool content.
		if (mcp.isError) {
			const summary = "Refused: rejected: unknown_doc";
			expect(cli.err).toContain(summary);
			expect(cliText.startsWith(`${summary}\n\n`)).toBe(true);
			cliText = cliText.slice(summary.length + 2);
		}
		// Successful CLI calls already append the contract's copyable examples.
		if (!mcp.isError) {
			const examples = getToolContract("spellkave_docs").cli!.examples!;
			const suffix = "\n\nNext:\n" + examples.map(example => `  ${example.command} — ${example.description}`).join("\n");
			expect(cliText.endsWith(suffix)).toBe(true);
			cliText = cliText.slice(0, -suffix.length);
		}
		expect(toolSyntax(cliText)).toBe(text);
		expect(cliText.includes(CLI_PLUGIN_PAGE_HINT)).toBe(mcp.isError && "doc" in params);
		for (const hint of hints) expect(text).toContain(hint);
		// Check actual host syntax as well as equality after normalization.
		if (hints.some(hint => hint.includes('doc "<id>"'))) expect(cliText).toContain('sk docs <id>');
		if (hints.some(hint => hint.includes('full:true'))) expect(cliText).toContain('--full');
		if (hints.some(hint => hint.includes('section'))) expect(cliText).toContain('--section');
		if (hints.some(hint => hint.includes('spellkave_explain'))) expect(cliText).toContain('sk explain');
		const json = collect();
		await runCli(["--format", "json", "--no-target", "docs", ...args], json.io);
		expect(JSON.parse(json.out[0]!).details).toEqual(mcp.structuredContent);
	});
}

test("discovers docs through CLI help", async ({ registered: _registered }) => {
	const help = collect();
	expect(await runCli(["help", "docs"], help.io)).toBe(0);
	expect(help.out.join("\n").split("\n")[0]).toBe("sk docs — Modding Docs");
});

test("serves explain discovery with host-specific hints", async ({ registered }) => {
	// Explain discovery uses the same host-selected style.
	const cli = collect();
	expect(await runCli(["--no-target", "explain", "table", "--prefix", "entity"], cli.io)).toBe(0);
	const result = await registered.get("spellkave_explain")!.execute("explain-parity", { kind: "table", prefix: "entity" });
	const text = result.content.map(block => block.type === "text" ? block.text : "").join("\n");
	expect(cli.out.join("\n")).toContain("sk explain table <id>");
	expect(text).toContain('spellkave_explain kind:"table" id:"<id>"');
});
