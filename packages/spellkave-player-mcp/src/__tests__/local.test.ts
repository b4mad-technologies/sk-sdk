// A player runs the local stdio MCP and gets the same tools as the hosted gateway, with
// identity taken from a persona profile on disk. If it breaks, local play differs from
// hosted play or binds the wrong hero. In-process client with injected gh and worktree
// profiles; the live half needs a staged adventure on this worktree's node
// (SPELLKAVE_LOCAL_NODE, `just play-stage <adventure>`). Bead: sk-jay0.7.170.

// keep-file(K2): the local stdio MCP through an in-process client, injected gh and worktree profiles; its binary needs a staged node

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	createMcpHandler,
	InMemoryTransport,
	type JSONRPCMessage,
	LATEST_PROTOCOL_VERSION,
	type McpServer,
} from "@modelcontextprotocol/server";
import { readPublicDocs } from "@spellkave/host/public-docs";
import {
	AUTHOR_TOOL_CONTRACTS,
	type DocsAudience,
	DM_TOOL_CONTRACTS,
	DOCS_TOOL,
	docsToolPresentation,
	PLAYER_TOOL_NAMES,
	TOOL_LOADER,
	toolContractsForGroups,
} from "@spellkave/tool-contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SPELLKAVE_FEEDBACK_TOOL } from "../feedback.ts";
import {
	createGhFeedbackSink,
	createLocalFeedbackSink,
	createLocalPlayerMcp,
	LOCAL_PLAYER_MCP_SERVER_NAME,
	LOCAL_PLAYER_PROFILE_ENV,
	LocalPlayerMcpUsageError,
	resolveLocalPlayerBinding,
	withJsonlFallback,
} from "../local.ts";
import { PLAYER_MCP_INITIALIZE_INSTRUCTIONS } from "../tools.ts";

const TOKEN = "test-token-abc";

const docsToolPresentationAsListed = (audience: DocsAudience) => {
	const { label, description } = docsToolPresentation(audience);
	return { title: label, description };
};

function fakeWorktree(profiles: Record<string, string> = {}): string {
	const root = mkdtempSync(join(tmpdir(), "sk-player-mcp-local-"));
	mkdirSync(join(root, ".git"));
	mkdirSync(join(root, ".local", "profiles"), { recursive: true });
	const tokenPath = join(root, ".local", "token");
	writeFileSync(tokenPath, `${TOKEN}\n`, { mode: 0o600 });
	for (const [name, actor] of Object.entries(profiles)) {
		writeFileSync(
			join(root, ".local", "profiles", `${name}.toml`),
			[
				"[connection]",
				'url = "http://127.0.0.1:4242"',
				'db = "spellkave-test"',
				"",
				"[identity]",
				'role = "player"',
				`in_world_self = "${actor}"`,
				"",
				"[identity.credential]",
				'kind = "file"',
				`path = "${tokenPath}"`,
				"",
			].join("\n"),
		);
	}
	return root;
}

const cleanups: string[] = [];
afterEach(() => {
	for (const dir of cleanups.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("resolveLocalPlayerBinding", () => {
	it("takes the single worktree profile when none is named", () => {
		const root = fakeWorktree({ hero: "7" });
		cleanups.push(root);
		const resolved = resolveLocalPlayerBinding({ worktreeRoot: root, env: {} });
		expect(resolved.profileName).toBe("hero");
		expect(resolved.binding).toEqual({
			url: "http://127.0.0.1:4242",
			db: "spellkave-test",
			// sha256 of the token, never the token — same derivation as `sk`.
			identity: expect.stringMatching(/^[0-9a-f]{64}$/),
			actorId: "7",
		});
		expect(resolved.binding.identity).not.toContain(TOKEN);
		expect(resolved.token).toBe(TOKEN);
	});

	it("needs a name when several worktree profiles exist, from the flag or the env", () => {
		const root = fakeWorktree({ hero: "7", sidekick: "9" });
		cleanups.push(root);
		expect(() => resolveLocalPlayerBinding({ worktreeRoot: root, env: {} })).toThrow(
			LocalPlayerMcpUsageError,
		);
		expect(
			resolveLocalPlayerBinding({ worktreeRoot: root, profileName: "sidekick", env: {} }).binding
				.actorId,
		).toBe("9");
		expect(
			resolveLocalPlayerBinding({
				worktreeRoot: root,
				env: { [LOCAL_PLAYER_PROFILE_ENV]: "hero" },
			}).binding.actorId,
		).toBe("7");
	});

	it("names `just play-stage` when the worktree has no profile at all", () => {
		const root = fakeWorktree();
		cleanups.push(root);
		expect(() => resolveLocalPlayerBinding({ worktreeRoot: root, env: {} })).toThrow(
			/just play-stage/,
		);
	});
});

describe("createLocalPlayerMcp", () => {
	it("serves the hosted roster plus spellkave_feedback over a test client", async () => {
		const root = fakeWorktree({ hero: "7" });
		cleanups.push(root);
		const calls: string[] = [];
		const { server, resolved, feedbackPath } = await createLocalPlayerMcp({
			worktreeRoot: root,
			env: {},
			attach: async () => ({
				invoke: async (tool) => {
					calls.push(tool);
					return {
						ok: true,
						result: { content: [{ type: "text", text: `${tool} ok` }] },
					} as never;
				},
			}),
		});
		expect(resolved.binding.actorId).toBe("7");
		expect(feedbackPath).toBe(join(root, ".local", "player-mcp-local", "feedback.jsonl"));
		const lowLevel = (server as unknown as { server: { _instructions?: string } }).server;
		expect(lowLevel._instructions).toBe(PLAYER_MCP_INITIALIZE_INSTRUCTIONS);
		const registered = (server as unknown as { _registeredTools: Record<string, unknown> })
			._registeredTools;
		expect(Object.keys(registered).sort()).toEqual(
			[DOCS_TOOL, ...PLAYER_TOOL_NAMES, SPELLKAVE_FEEDBACK_TOOL].sort(),
		);
	});

	// The local server knows the session's roster, so it fixes the docs view from it.
	it("serves a PLAYER session player docs and an AUTHOR session verified discovery", async () => {
		const root = fakeWorktree({ hero: "7" });
		cleanups.push(root);
		// `undefined` is a session client without a roster method.
		const serve = async (roster: readonly string[] | undefined, method: string, params: unknown) => {
			const { server } = await createLocalPlayerMcp({
				worktreeRoot: root,
				env: {},
				attach: async () => ({
					invoke: async () => {
						throw new Error("docs never reach the world");
					},
					...(roster === undefined
						? {}
						: { toolNames: async () => ({ id: 1, ok: true as const, result: [...roster] }) }),
				}),
			});
			const handler = createMcpHandler(() => server, { legacy: "stateless" });
			const response = await handler.fetch(
				new Request("http://localhost/mcp", {
					method: "POST",
					headers: {
						accept: "application/json, text/event-stream",
						"content-type": "application/json",
						host: "localhost",
					},
					body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
				}),
			);
			const text = await response.text();
			const data = response.headers.get("content-type")?.includes("text/event-stream")
				? text.split("\n").find((line) => line.startsWith("data: "))?.slice("data: ".length)
				: text;
			return (JSON.parse(data ?? "{}") as { result: Record<string, unknown> }).result;
		};
		const docs = async (roster: readonly string[] | undefined, args: unknown) => {
			const result = (await serve(roster, "tools/call", { name: DOCS_TOOL, arguments: args })) as {
				content: Array<{ text: string }>;
				structuredContent?: Record<string, unknown>;
				isError?: boolean;
			};
			return { isError: result.isError === true, text: result.content[0]!.text, details: (result.structuredContent ?? {}) as any };
		};
		type Listed = {
			name: string;
			title?: string;
			description?: string;
			inputSchema?: { properties?: Record<string, { description?: string }> };
		};
		const listed = async (roster: readonly string[] | undefined) =>
			((await serve(roster, "tools/list", {})) as { tools: Listed[] }).tools.find((tool) => tool.name === DOCS_TOOL);
		const player = [...PLAYER_TOOL_NAMES];
		const author = AUTHOR_TOOL_CONTRACTS.map((tool) => tool.name);

		expect(await listed(player)).toMatchObject(docsToolPresentationAsListed("player"));
		expect(await listed(author)).toMatchObject(docsToolPresentationAsListed("author"));
		expect((await listed(player))?.inputSchema?.properties?.section?.description).toContain("'Orient'");
		expect((await listed(author))?.inputSchema?.properties?.section?.description).toContain("'Fact shape'");

		// No roster method: the server offers the default PLAYER tools, so the player view.
		expect(await listed(undefined)).toMatchObject({
			title: "Spellkave Help",
			description: docsToolPresentation("player").description,
		});
		const noRoster = await docs(undefined, {});
		expect(noRoster.details.ids).toEqual(["first-life", "first-meal", "currents", "food-particles", "sensing", "harm-and-shelter", "agents", "cli/configure", "player/workflows"]);
		expect((await docs(undefined, { doc: "tool-reference" })).details).toMatchObject({
			error: "unknown_doc",
		});

		// A forged audience in the arguments changes nothing.
		const forged = await docs(player, { audience: "author" });
		expect(forged.text).not.toContain("tool-reference");
		const forgedFetch = await docs(player, { doc: "tool-reference", audience: "author" });
		expect(forgedFetch.isError).toBe(true);
		expect(forgedFetch.text).not.toContain("AUTHOR verbs");

		const playerIndex = await docs(player, {});
		expect(playerIndex.details.ids).toEqual(["first-life", "first-meal", "currents", "food-particles", "sensing", "harm-and-shelter", "agents", "cli/configure", "player/workflows"]);
		const hidden = await docs(player, { doc: "tool-reference" });
		expect(hidden.isError).toBe(true);
		expect(hidden.details).toMatchObject({ error: "unknown_doc", doc: null });
		expect((await docs(player, { doc: "player/workflows", section: "Orient" })).details.doc.section).toBe("Orient");
		for (const id of (await docs(player, { query: "manifest tool reference", limit: 20 })).details.ids) {
			expect(["first-life", "first-meal", "currents", "food-particles", "sensing", "harm-and-shelter", "agents", "cli/configure", "player/workflows"]).toContain(id);
		}

		for (const [roster, audience] of [[undefined, "player"], [player, "player"], [author, "author"]] as const) {
			for (const query of ["multiple accounts", "switch profiles", "login expired"]) {
				const answer = await docs(roster, { query });
				expect(answer.isError).toBe(false);
				expect(answer.details.ids.slice(0, 5)).toContain("cli/configure");
			}
			const params = { doc: "cli/configure", full: true };
			const opened = await docs(roster, params);
			expect(opened.isError).toBe(false);
			expect(opened.details).toEqual(readPublicDocs(params, undefined, audience).structuredContent);
			expect(opened.text).toContain("simulated provider");
		}

		const authorIndex = await docs(author, {});
		expect(authorIndex.details.ids).toEqual(readPublicDocs({}).structuredContent.ids);
		expect((await docs(author, { doc: "tool-reference", section: "spellkave_docs" })).details.doc.section).toBe(
			"`spellkave_docs`",
		);
	});

	it("appends feedback submissions to the worktree JSONL sink", async () => {
		const root = fakeWorktree();
		cleanups.push(root);
		const sink = createLocalFeedbackSink(root);
		const reference = await sink.submit({
			message: "the torch cannot be picked up",
			seat: { actor_id: "7" },
			submitted_at: "2026-09-25T00:00:00.000Z",
		});
		expect(reference.reference).toBe(`local:${sink.path}#1`);
	});
});

// A connected in-memory client: records every server notification.
async function connectClient(server: McpServer) {
	const [client, serverSide] = InMemoryTransport.createLinkedPair();
	const notifications: string[] = [];
	const pending = new Map<number, (message: JSONRPCMessage) => void>();
	let id = 0;
	client.onmessage = (message) => {
		if ("id" in message && message.id !== undefined && !("method" in message)) pending.get(message.id as number)?.(message);
		else if ("method" in message) notifications.push(message.method);
	};
	await server.connect(serverSide);
	await client.start();
	const request = (method: string, params: unknown = {}) =>
		new Promise<Record<string, any>>((resolve) => {
			id += 1;
			pending.set(id, (message) => resolve((message as { result: Record<string, any> }).result ?? message));
			void client.send({ jsonrpc: "2.0", id, method, params } as JSONRPCMessage);
		});
	await request("initialize", {
		protocolVersion: LATEST_PROTOCOL_VERSION,
		capabilities: {},
		clientInfo: { name: "test", version: "0" },
	});
	await client.send({ jsonrpc: "2.0", method: "notifications/initialized" } as JSONRPCMessage);
	const list = async () => ((await request("tools/list")).tools as Array<{ name: string }>).map((tool) => tool.name);
	return { request, list, notifications, close: () => client.close() };
}

// The default AUTHOR listing as written out, not derived from the contracts by the code under test.
const AUTHOR_LISTING = [
	"spellkave_docs", "spellkave_query", "spellkave_eval", "spellkave_map_graph", "spellkave_declare_inexpressible",
	"spellkave_note_doc_gap", "spellkave_author_place", "spellkave_link_places", "spellkave_bind_edge_affordance",
	"spellkave_set_movement_default", "spellkave_attach_map_layer", "spellkave_define_resource", "spellkave_place",
	"spellkave_remove_entity", "spellkave_bind_actor", "spellkave_tag_entity", "spellkave_equip_item", "spellkave_stow_item",
	"spellkave_define_behavior", "spellkave_define_entity_type", "spellkave_define_roll_table",
	"spellkave_define_modifier_target", "spellkave_define_condition", "spellkave_define_niche", "spellkave_define_affordance",
	"spellkave_define_capability", "spellkave_define_consequence", "spellkave_define_action", "spellkave_define_session",
	"spellkave_define_action_verb", "spellkave_define_bundle", "spellkave_define_trace_kind", "spellkave_set_metadata",
	"spellkave_write_rows", "spellkave_apply_manifest_delta", "spellkave_export", "spellkave_diff", "spellkave_applyset_apply",
	"spellkave_can_i", "spellkave_explain", "spellkave_get", "spellkave_describe", "spellkave_public_readers", "spellkave_grant_role",
	"spellkave_revoke_role", "spellkave_list_grants", "spellkave_export_grants", "spellkave_prepare_hand_over",
	"spellkave_hand_over_role", "spellkave_render_scene", "spellkave_stage_scene", "spellkave_feedback",
];
const CORE_LISTING = [
	"spellkave_docs", "spellkave_query", "spellkave_author_place", "spellkave_link_places", "spellkave_place",
	"spellkave_bind_actor", "spellkave_define_bundle", "spellkave_write_rows", "spellkave_apply_manifest_delta",
	"spellkave_explain", "spellkave_get", "spellkave_feedback", "spellkave_load_tools",
];

describe("AUTHOR tool loading over local stdio", () => {
	const author = AUTHOR_TOOL_CONTRACTS.map((tool) => tool.name);
	const start = async (initial: readonly string[], options: { toolLoading?: string; env?: NodeJS.ProcessEnv } = {}) => {
		const root = fakeWorktree({ hero: "7" });
		cleanups.push(root);
		const calls: string[] = [];
		const roster = { names: [...initial] };
		const { server } = await createLocalPlayerMcp({
			worktreeRoot: root,
			env: options.env ?? {},
			toolLoading: options.toolLoading,
			attach: async () => ({
				invoke: async (tool) => {
					calls.push(tool);
					return { ok: true, result: { content: [{ type: "text", text: `${tool} ok` }] } } as never;
				},
				toolNames: async () => ({ id: 1, ok: true as const, result: [...roster.names] }),
			}),
		});
		return { server, calls, roster, ...(await connectClient(server)) };
	};
	const load = async (session: Awaited<ReturnType<typeof start>>, groups: string[]) =>
		(await session.request("tools/call", { name: TOOL_LOADER.name, arguments: { groups } })) as { content: Array<{ text: string }>; isError?: boolean };

	it("lists every tool by default and with mode all, without the loader", async () => {
		const unset = await start(author);
		const all = await start(author, { toolLoading: "all", env: { SPELLKAVE_AUTHOR_TOOL_LOADING: "on-demand" } });
		expect(await unset.list()).toEqual(AUTHOR_LISTING);
		expect(await all.list()).toEqual(AUTHOR_LISTING);
		expect(JSON.stringify(await all.request("tools/list"))).toBe(JSON.stringify(await unset.request("tools/list")));
		await unset.close(); await all.close();
	});

	it("starts on-demand with core and the loader; a load appends its group, announces it and reaches the daemon", async () => {
		const session = await start(author, { env: { SPELLKAVE_AUTHOR_TOOL_LOADING: "on-demand" } });
		expect(await session.list()).toEqual(CORE_LISTING);
		const loaderListed = ((await session.request("tools/list")).tools as Array<{ name: string; description: string; _meta?: Record<string, unknown> }>)
			.find((tool) => tool.name === TOOL_LOADER.name);
		expect(loaderListed?.description).toBe(TOOL_LOADER.description);
		expect(loaderListed?._meta?.["spellkave/promptSnippet"]).toBe(TOOL_LOADER.promptSnippet);

		const hidden = await session.request("tools/call", { name: "spellkave_list_grants", arguments: {} });
		expect(JSON.stringify(hidden)).toContain("spellkave_list_grants disabled");
		expect(session.calls).toEqual([]);

		const before = session.notifications.length;
		const loaded = await load(session, ["access", "map"]);
		expect(loaded.content[0]!.text).toContain("Loaded groups: access, map.");
		expect(session.notifications.slice(before)).toContain("notifications/tools/list_changed");
		expect(await session.list()).toEqual([
			...CORE_LISTING,
			...toolContractsForGroups("AUTHOR", ["access"]).map((tool) => tool.name),
			...toolContractsForGroups("AUTHOR", ["map"]).map((tool) => tool.name),
		]);
		await session.request("tools/call", { name: "spellkave_list_grants", arguments: {} });
		expect(session.calls).toEqual(["spellkave_list_grants"]);
		const unknown = await load(session, ["core"]);
		expect(unknown.isError).toBe(true);
		await session.close();
	});

	it("keeps the loader after everything is loaded, and a repeated load answers", async () => {
		const session = await start(author, { toolLoading: "on-demand" });
		const groups = ["inventory", "catalog", "actions", "map", "release", "access", "scenes", "feedback"];
		await load(session, groups);
		expect(new Set(await session.list())).toEqual(new Set([...AUTHOR_LISTING, TOOL_LOADER.name]));
		expect((await session.list()).slice(0, CORE_LISTING.length)).toEqual(CORE_LISTING);
		const again = await load(session, ["scenes"]);
		expect(again.isError).not.toBe(true);
		expect(again.content[0]!.text).toContain("Already loaded: scenes.");
		await session.close();
	});

	it("reads the daemon's current roster before a load: a revoked tool is not added, a granted one is", async () => {
		const session = await start(["spellkave_docs", "spellkave_query", "spellkave_list_grants"], { toolLoading: "on-demand" });
		session.roster.names = ["spellkave_docs", "spellkave_query", "spellkave_export_grants", "spellkave_stage_scene"];
		const loaded = await load(session, ["access", "release"]);
		expect(loaded.content[0]!.text).toContain("Added tools: spellkave_export_grants.");
		expect(loaded.content[0]!.text).toContain("Unavailable: release;");
		expect(await session.list()).toEqual(["spellkave_docs", "spellkave_query", "spellkave_feedback", TOOL_LOADER.name, "spellkave_export_grants"]);
		const revoked = await session.request("tools/call", { name: "spellkave_list_grants", arguments: {} });
		expect(JSON.stringify(revoked)).toContain("not found");
		await session.request("tools/call", { name: "spellkave_export_grants", arguments: {} });
		expect(session.calls).toEqual(["spellkave_export_grants"]);
		await session.close();
	});

	it("leaves PLAYER and DM sessions unchanged in on-demand mode, even with a bad mode value", async () => {
		for (const roster of [[...PLAYER_TOOL_NAMES], DM_TOOL_CONTRACTS.map((tool) => tool.name)]) {
			const plain = await start(roster);
			const onDemand = await start(roster, { toolLoading: "on-demand" });
			const bad = await start(roster, { env: { SPELLKAVE_AUTHOR_TOOL_LOADING: "lazy" } });
			expect(JSON.stringify(await onDemand.request("tools/list"))).toBe(JSON.stringify(await plain.request("tools/list")));
			expect(JSON.stringify(await bad.request("tools/list"))).toBe(JSON.stringify(await plain.request("tools/list")));
			expect(await onDemand.list()).not.toContain(TOOL_LOADER.name);
			await plain.close(); await onDemand.close(); await bad.close();
		}
	});

	it("refuses an unknown mode for an AUTHOR roster as a usage error", async () => {
		await expect(start(author, { toolLoading: "lazy" })).rejects.toBeInstanceOf(LocalPlayerMcpUsageError);
		await expect(start(author, { env: { SPELLKAVE_AUTHOR_TOOL_LOADING: "lazy" } })).rejects.toThrow(/SPELLKAVE_AUTHOR_TOOL_LOADING must be all or on-demand/);
	});

	it("refuses an empty --tool-loading= before resolving a profile", async () => {
		const entry = fileURLToPath(new URL("../local-main.ts", import.meta.url));
		const child = spawn(process.execPath, ["--import", "tsx", entry, "--tool-loading="], { stdio: ["ignore", "ignore", "pipe"] });
		let stderr = "";
		child.stderr.on("data", (chunk) => { stderr += String(chunk); });
		const code = await new Promise<number | null>((resolve) => child.once("close", resolve));
		expect(code).toBe(2);
		expect(stderr).toContain("--tool-loading needs all or on-demand");
	});
});

describe("createGhFeedbackSink", () => {
	it("files the hosted issue shape through gh with a local provenance section", async () => {
		const seen: string[][] = [];
		const sink = createGhFeedbackSink(
			"example/repo",
			{ worktreeRoot: "/wt", url: "http://127.0.0.1:11502", db: "spellkave-dev" },
			async (args) => {
				seen.push([...args]);
				return "https://github.com/example/repo/issues/1\n";
			},
		);
		const { reference } = await sink.submit({
			message: "the torch cannot be picked up",
			category: "bug",
			seat: { actor_id: "1", world_slug: "kavemouth-local" },
			submitted_at: "2026-09-25T00:00:00.000Z",
		});
		expect(reference).toBe("https://github.com/example/repo/issues/1");
		expect(seen[0]?.slice(0, 3)).toEqual(["label", "create", "feedback:local"]);
		const args = seen[1] as string[];
		expect(args.slice(0, 4)).toEqual(["issue", "create", "--repo", "example/repo"]);
		expect(args[args.indexOf("--title") + 1]).toBe(
			"feedback(kavemouth-local): the torch cannot be picked up",
		);
		const body = args[args.indexOf("--body") + 1] as string;
		expect(body).toMatch(/## Player feedback/);
		expect(body).toMatch(/### Local provenance/);
		expect(body).toMatch(/127\.0\.0\.1:11502 db=spellkave-dev/);
		const labels = args.filter((_, i) => args[i - 1] === "--label");
		expect(labels).toEqual(["feedback", "world:kavemouth-local", "seat:1", "feedback:local"]);
	});

	it("retries with the guaranteed labels when world:/seat: labels do not exist", async () => {
		const seen: string[][] = [];
		const sink = createGhFeedbackSink(
			"example/repo",
			{ worktreeRoot: "/wt", url: "u", db: "d" },
			async (args) => {
				seen.push([...args]);
				if (args[0] === "issue" && args.includes("world:kavemouth-local")) {
					throw new Error("could not add label: 'world:kavemouth-local' not found");
				}
				return "https://github.com/example/repo/issues/2";
			},
		);
		const { reference } = await sink.submit({
			message: "x",
			seat: { actor_id: "1", world_slug: "kavemouth-local" },
			submitted_at: "2026-09-25T00:00:00.000Z",
		});
		expect(reference).toBe("https://github.com/example/repo/issues/2");
		const retry = seen[2] as string[];
		expect(retry.filter((_, i) => retry[i - 1] === "--label")).toEqual([
			"feedback",
			"feedback:local",
		]);
	});

	it("falls back to the JSONL sink when gh fails", async () => {
		const root = fakeWorktree();
		cleanups.push(root);
		const jsonl = createLocalFeedbackSink(root);
		const sink = withJsonlFallback(
			createGhFeedbackSink(
				"example/repo",
				{ worktreeRoot: root, url: "u", db: "d" },
				async () => {
					throw new Error("gh: not logged in");
				},
			),
			jsonl,
		);
		const { reference } = await sink.submit({
			message: "x",
			seat: { actor_id: "1" },
			submitted_at: "2026-09-25T00:00:00.000Z",
		});
		expect(reference).toBe(`local:${jsonl.path}#1`);
	});

	it("rejects a repo that is not owner/name", () => {
		expect(() =>
			createGhFeedbackSink("spellkave", { worktreeRoot: "/wt", url: "u", db: "d" }, async () => ""),
		).toThrow(LocalPlayerMcpUsageError);
	});
});

// Disabled by default: needs a live Spellkave node. Opt in with SPELLKAVE_LOCAL_NODE=1. sk-sdk tests run without a server; the fate of this file is tracked in sk-jay0.7.405.75.

// --- live half: a real stdio process against this worktree's staged node -----

const LIVE = process.env.SPELLKAVE_LOCAL_NODE === "1";
const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function rpc(id: number, method: string, params: unknown = {}): string {
	return `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
}

describe.skipIf(!LIVE)("bin/sk-player-mcp against the staged node (SPELLKAVE_LOCAL_NODE=1)", () => {
	it("initializes, lists the hosted roster and reads the persona's scene", async () => {
		const child = spawn(join(REPO_ROOT, "bin", "sk-player-mcp"), [], {
			cwd: REPO_ROOT,
			stdio: ["pipe", "pipe", "pipe"],
		});
		let stderr = "";
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString();
		});
		const lines: string[] = [];
		let buffer = "";
		child.stdout.on("data", (chunk: Buffer) => {
			buffer += chunk.toString();
			const parts = buffer.split("\n");
			buffer = parts.pop() ?? "";
			lines.push(...parts.filter((line) => line.trim().length > 0));
		});
		const waitFor = (id: number): Promise<Record<string, unknown>> =>
			new Promise((resolve, reject) => {
				const deadline = Date.now() + 60_000;
				const tick = (): void => {
					for (const line of lines) {
						const message = JSON.parse(line) as Record<string, unknown>;
						if (message.id === id) {
							resolve(message);
							return;
						}
					}
					if (Date.now() > deadline) {
						reject(new Error(`no response for id ${id}; stderr: ${stderr}`));
						return;
					}
					setTimeout(tick, 100);
				};
				tick();
			});
		try {
			child.stdin.write(
				rpc(1, "initialize", {
					protocolVersion: "2025-06-18",
					capabilities: {},
					clientInfo: { name: "local.test", version: "0" },
				}),
			);
			child.stdin.write(
				`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
			);
			const init = (await waitFor(1)).result as {
				serverInfo: { name: string };
				instructions: string;
			};
			expect(init.serverInfo.name).toBe(LOCAL_PLAYER_MCP_SERVER_NAME);
			expect(init.instructions).toBe(PLAYER_MCP_INITIALIZE_INSTRUCTIONS);

			child.stdin.write(rpc(2, "tools/list"));
			const tools = ((await waitFor(2)).result as { tools: Array<{ name: string }> }).tools.map(
				(tool) => tool.name,
			);
			expect(tools).toEqual([DOCS_TOOL, ...PLAYER_TOOL_NAMES, SPELLKAVE_FEEDBACK_TOOL]);

			child.stdin.write(rpc(3, "tools/call", { name: "spellkave_scene", arguments: {} }));
			const scene = (await waitFor(3)).result as {
				content: Array<{ type: string; text?: string }>;
				isError?: boolean;
			};
			expect(scene.isError).not.toBe(true);
			expect(scene.content[0]?.text).toMatch(/"node_id"/);
			expect(stderr).toMatch(/spellkave-player-mcp-local: profile '/);
		} finally {
			child.kill();
		}
	}, 90_000);
});

it("offers the same management operation only in the dedicated server", async () => {
	const { createManagementMcpServer, playerMcpToolDescriptors } = await import("../tools.ts");
	const { createMemoryOperationHost } = await import("@spellkave/tool-contracts/operation/testing");
	const { createNodeWorldServices } = await import("@spellkave/host/node");
	const { writeOidcCredential } = await import("@spellkave/world-client/oidc");
	const host = createMemoryOperationHost({ env: { HOME: "/memory" } });
	const services = createNodeWorldServices(host);
	const issuer = "https://issuer.example", resource = "https://world.example", api = "https://api-test.spellkave.com";
	const token = (aud: string) => ["h", Buffer.from(JSON.stringify({ iss: issuer, sub: "user_abc", client_id: "public", aud,
		exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url"), "s"].join(".");
	const posts: Record<string, unknown>[] = [];
	let answer: () => Response = () => Response.json({ name: "dev-ab-1", identity: "b".repeat(64) });
	const fetch = vi.fn(async (input: string, init: RequestInit) => {
		const url = String(input);
		if (url === issuer + "/.well-known/openid-configuration") return Response.json({ issuer, token_endpoint: issuer + "/token" });
		if (url === issuer + "/token") return Response.json({ access_token: token(api), refresh_token: "next" });
		if (url !== api + "/v1/worlds" || init.method !== "POST") throw new Error("wrong destination");
		posts.push(JSON.parse(String(init.body)));
		return answer();
	});
	vi.stubGlobal("fetch", fetch);
	const dir = mkdtempSync(join(tmpdir(), "sk-management-"));
	const client = await connectClient(await createManagementMcpServer(host, undefined, services));
	const name = "spellkave_world_create";
	try {
		expect(await client.list()).toEqual([name]);
		expect(playerMcpToolDescriptors.map(t => t.name)).not.toContain(name);
		const call = (args: object) => client.request("tools/call", { name, arguments: args });
		const request = { owner: "user_abc", server_version: "v1.2.3", api_url: api, request_id: "a".repeat(32) };
		// The retired pilot argument, a custom origin, a foreign API and a missing environment are refused.
		for (const args of [{ target: "test" }, { ...request, allow_custom_api: true }, { ...request, api_url: "https://api.example" },
			{ ...request, api_url: undefined }]) expect((await call(args)).isError).toBe(true);
		// Without a login the request stops before any network call, with a fixed message.
		const refused = await call(request);
		expect(refused.isError).toBe(true);
		expect(refused.content[0].text).toBe("Management operation unavailable. No request was sent to the API. Check the sk login and retry.");
		services.login = () => { throw new Error("private diagnostic"); };
		expect(JSON.stringify(await call(request))).not.toContain("private diagnostic");
		expect(fetch).not.toHaveBeenCalled();

		const file = join(dir, "managed.json");
		writeOidcCredential(file, { format: "spellkave-oidc-v1", issuer, resource, client_id: "public",
			access_token: token(resource), refresh_token: "first", expires_at: Date.now() + 600_000 });
		services.login = () => ({ url: resource, identity: { credential: { kind: "file", path: file } },
			login: { issuer, client_id: "public", audience: resource } }) as ReturnType<typeof services.login>;
		// A signed-in caller creates a world. The receipt carries the request ID.
		const created = await call(request);
		expect(created.isError).toBe(false);
		expect(JSON.parse(created.content[0].text)).toEqual({ kind: "ok",
			value: { name: "dev-ab-1", identity: "b".repeat(64), requestId: request.request_id } });
		// Neither a request ID nor a name: refused before any request.
		const { request_id: _, ...unnamed } = request;
		expect(JSON.parse((await call(unnamed)).content[0].text)).toMatchObject({ kind: "rejected", code: "invalid_request" });
		expect(posts).toHaveLength(1);
		// The reply is lost after the request left. The answer names only the request ID,
		// and the repeated call sends the same one.
		answer = () => { throw new Error("private socket diagnostic"); };
		const lost = await call({ ...unnamed, name: "dev-ab-2" });
		const sent = posts.at(-1)!.requestId as string;
		expect(lost.isError).toBe(true);
		expect(lost.content[0].text).toBe(`Management operation not confirmed. Retry with request_id ${sent} and leave every other field unchanged. A changed request is refused with 409.`);
		answer = () => Response.json({ name: "dev-ab-2", identity: "c".repeat(64) });
		expect((await call({ ...unnamed, name: "dev-ab-2", request_id: sent })).isError).toBe(false);
		expect(posts.slice(-2).map(post => post.requestId)).toEqual([sent, sent]);
	} finally { vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); await client.close(); }
});
