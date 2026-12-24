import { managementDescriptors } from "./management-descriptors.ts";
import { createNodeWorldServices, type WorldManagementServices } from "@spellkave/host/node";
import {
	type CallToolResult,
	fromJsonSchema,
	type JsonSchemaType,
	McpServer,
	type RegisteredTool,
	type ServerContext,
} from "@modelcontextprotocol/server";
import type { OperationInvocationOptions } from "@spellkave/tool-contracts/operation";
import { readPublicDocs } from "@spellkave/host/public-docs";
import {
	AUTHOR_TOOL_CONTRACTS,
	DOCS_TOOL,
	type DocsAudience,
	type DocsVersionEvidence,
	docsAudienceForTools,
	docsToolPresentation,
	getToolContract,
	modelToolDescription,
	PLAYER_TOOL_CONTRACTS,
	TOOL_LOADER,
	type ToolContract,
	type ToolLoadout,
	toolLoadResultText,
} from "@spellkave/tool-contracts";

import {
	FEEDBACK_TOOL_DESCRIPTION,
	FEEDBACK_TOOL_INPUT_SCHEMA,
	SPELLKAVE_FEEDBACK_TOOL,
} from "./feedback-constants.ts";
import { gatewayEnvironment } from "./program-config.ts";
import { tupleInputSchema } from "./tuple-validator.ts";

// GHSA-46jr-4wx8-v453: count array entries and object members before schema validation.
// PLAYER/feedback: twice the 32 KiB diagnostic section's maximum JSON element density.
export const PLAYER_MCP_MAX_INPUT_ELEMENTS = 32_768;
// 10x the largest parsed manifest in the 1,921-file SRD/adventure corpus (27,503).
// Portable-source TOML stays a string; 128 fragments add only 387 source elements.
export const AUTHOR_MCP_MAX_INPUT_ELEMENTS = 275_030;

export const PLAYER_MCP_SERVER_INFO = {
	name: "spellkave-player",
	version: "0.0.0",
} as const;

/**
 * sk-0m4.120.13: the deployed revision as the MCP server version. The deployment
 * supplies `SPELLKAVE_IMAGE_TAG` (e.g. `sha-919f9ae5`) into the gateway
 * container, so `initialize`, the feedback bundle's `versions.gateway`, and
 * the triage postscript's `observed-base` all name the same commit. Local
 * dev without the variable keeps the `0.0.0` literal — an honest "unknown".
 */
export function playerMcpServerInfo(env: NodeJS.ProcessEnv = process.env): {
	name: string;
	version: string;
} {
	const tag = env[gatewayEnvironment.imageTag.name]?.trim();
	return { name: PLAYER_MCP_SERVER_INFO.name, version: tag || PLAYER_MCP_SERVER_INFO.version };
}

export const PLAYER_MCP_PROMPT_SNIPPET_META_KEY = "spellkave/promptSnippet";
export const PLAYER_MCP_PROMPT_GUIDELINES_META_KEY = "spellkave/promptGuidelines";

/**
 * MCP InitializeResult.instructions — how to play this staged-push world
 * (sk-gejh). Compact English for the client model at connect time.
 */
export const PLAYER_MCP_INITIALIZE_INSTRUCTIONS = [
	"spellkave_docs serves curated public help without a character or author grant; search with query, then retrieve the returned doc ID. Help never grants world authority.",
	"Spellkave is a persistent live game world. NPCs and the DM keep acting asynchronously even when you do nothing.",
	"There are no out-of-band push messages. Fresh world news reaches you only on your next tool call: changes caused by OTHER actors or the world (you were hit, a reaction window opened, someone spoke, XP landed) arrive as world_events attached to that response; changes caused by your OWN action arrive as its consequences / world_deltas.",
	"After an action whose outcome you still need (for example a DM confirmation), call a suitable look/status tool again instead of telling the player it is impossible or 'not processed yet'.",
	"The word session in tool names and answers means the in-world turn/scene session, not your MCP connection.",
	"no_session only means there is no turn-based scene open right now — exploration and character setup still work.",
	"spellkave_feedback records player bug/confusing/idea notes. Always ask the player before attaching the diagnostic report (include_report).",
].join("\n");

export type PlayerMcpToolHandler = (
	toolName: string,
	args: unknown,
	options?: OperationInvocationOptions,
) => CallToolResult | Promise<CallToolResult>;

/**
 * The Remote MCP projection of the host-neutral PLAYER registry. No tool name,
 * description, schema, order, or prompt hint is re-authored in this package. The
 * description is the model text: prose plus the contract's example calls.
 * Gateway-local ops tools (today: spellkave_feedback) are registered separately.
 */
export function mcpToolDescriptors(contracts: readonly ToolContract[]) {
	return contracts.map((definition) => ({
		name: definition.name,
		title: definition.label,
		description: modelToolDescription(definition),
		inputSchema: tupleInputSchema(definition.parameters as JsonSchemaType),
		_meta: {
			...(definition.promptSnippet === undefined
				? {}
				: { [PLAYER_MCP_PROMPT_SNIPPET_META_KEY]: definition.promptSnippet }),
			...(definition.promptGuidelines === undefined
				? {}
				: { [PLAYER_MCP_PROMPT_GUIDELINES_META_KEY]: definition.promptGuidelines }),
		},
	}));
}

export const playerMcpToolDescriptors = mcpToolDescriptors(PLAYER_TOOL_CONTRACTS);

// Product help is offered independently of world/character/authority ports.
// Offer the AUTHOR contract's docs tool without any of its mutation operations;
// label, description and field texts follow the audience the host fixes.
export function docsMcpToolDescriptor(audience: DocsAudience) {
	const presentation = docsToolPresentation(audience);
	return {
		name: DOCS_TOOL,
		title: presentation.label,
		description: presentation.description,
		inputSchema: fromJsonSchema(presentation.parameters as JsonSchemaType),
	};
}

/** Gateway-local PLAYER ops tools (not part of the companion gameplay registry). */
export const playerMcpGatewayToolDescriptors = [
	{
		name: SPELLKAVE_FEEDBACK_TOOL,
		title: "Spellkave Feedback",
		description: FEEDBACK_TOOL_DESCRIPTION,
		inputSchema: fromJsonSchema(FEEDBACK_TOOL_INPUT_SCHEMA as unknown as JsonSchemaType),
		_meta: {
			[PLAYER_MCP_PROMPT_SNIPPET_META_KEY]:
				"Ask the player for consent before include_report=true; return the reference id.",
		},
	},
] as const;

/** Build one fresh SDK server for one stateless Streamable HTTP request. */
export function createPlayerMcpServer(
	handler: PlayerMcpToolHandler,
	serverInfo: { name: string; version: string } = playerMcpServerInfo(),
	toolNames?: readonly string[],
	docsVersionEvidence?: Readonly<DocsVersionEvidence>,
	requestedToolName?: string,
	/**
	 * Docs view fixed by the transport. Omitted, it follows `toolNames`; without a
	 * roster the server offers the default PLAYER tools, so it is `player`.
	 */
	docsAudience: DocsAudience = toolNames === undefined ? "player" : docsAudienceForTools(toolNames),
	/**
	 * Which registered tools the model sees. Omitted or in mode `all`, every tool is listed.
	 * In `on-demand` mode see {@link McpToolLoading}. Only a server that lives for the whole
	 * session, such as the local stdio server, can keep loads.
	 */
	toolLoading?: McpToolLoading,
): McpServer {
	const requestNames = requestedToolName === undefined ? (toolNames ?? []) : [requestedToolName];
	const authorRequest = requestNames.some((name) =>
		AUTHOR_TOOL_CONTRACTS.some((tool) => tool.name === name && name !== DOCS_TOOL),
	);
	const server = new McpServer(serverInfo, {
		maxToolInputElements: authorRequest
			? AUTHOR_MCP_MAX_INPUT_ELEMENTS
			: PLAYER_MCP_MAX_INPUT_ELEMENTS,
		instructions: PLAYER_MCP_INITIALIZE_INSTRUCTIONS,
	});
	const docsDescriptor = docsMcpToolDescriptor(docsAudience);
	// Every registration, in the SDK's insertion order, with what it takes to register it again.
	const tools: ToolRegistry = new Map();
	const add = (name: string, config: ToolConfig, callback: ToolCallback) =>
		tools.set(name, { config, callback, tool: registerOn(server, name, config, callback) });
	add(docsDescriptor.name, docsDescriptor, (args) => readPublicDocs(args, docsVersionEvidence, docsAudience));
	const contractConfig = (descriptor: ReturnType<typeof mcpToolDescriptors>[number]): ToolConfig => ({
		title: descriptor.title,
		description: descriptor.description,
		inputSchema: descriptor.inputSchema,
		_meta: descriptor._meta,
	});
	for (const descriptor of toolNames === undefined
		? playerMcpToolDescriptors
		: mcpToolDescriptors(toolNames.filter((name) => name !== DOCS_TOOL).map(getToolContract))) {
		add(descriptor.name, contractConfig(descriptor), (args, ctx) => callWithContext(handler, descriptor.name, args, ctx));
	}
	for (const descriptor of playerMcpGatewayToolDescriptors) {
		add(
			descriptor.name,
			{
				title: descriptor.title,
				description: descriptor.description,
				inputSchema: descriptor.inputSchema,
				_meta: descriptor._meta,
			},
			(args, ctx) => callWithContext(handler, descriptor.name, args, ctx),
		);
	}
	if (toolLoading !== undefined && toolLoading.loadout.mode !== "all") {
		// A contract tool granted after start registers like the ones above.
		const addContract = (name: string) => {
			const [descriptor] = mcpToolDescriptors([getToolContract(name)]);
			add(name, contractConfig(descriptor!), (args, ctx) => callWithContext(handler, name, args, ctx));
		};
		registerToolLoader(server, tools, addContract, toolLoading);
	}
	return server;
}

/** Keep transient notifications outside the stable final tool result. */
async function callWithContext(handler: PlayerMcpToolHandler, name: string, args: unknown, ctx?: ServerContext): Promise<CallToolResult> {
	if (!ctx) return handler(name, args);
	const token = ctx.mcpReq._meta?.progressToken;
	let sequence = 0;
	let pending = Promise.resolve();
	let active = true;
	try {
		return await handler(name, args, {
			signal: ctx.mcpReq.signal,
			...(token === undefined ? {} : { progress(event) {
				if (!active || ctx.mcpReq.signal.aborted) return;
				const progress = ++sequence;
				pending = pending.then(() => ctx.mcpReq.notify({ method: "notifications/progress", params: { progressToken: token, progress, message: event.message } })).catch(() => {});
			} }),
		});
	} finally { active = false; await pending; }
}

/** On-demand tool loading for one long-lived MCP server. */
export interface McpToolLoading {
	loadout: ToolLoadout;
	/**
	 * The session's current tool roster, read before each load so the load reflects grants
	 * and revocations since the server started. Undefined keeps the roster it has.
	 */
	roster?: () => Promise<readonly string[] | undefined>;
}

// Kept loose on purpose: the registry only hands back what was registered before.
type ToolConfig = { title?: string; description?: string; inputSchema?: unknown; _meta?: Record<string, unknown> };
type ToolCallback = (args: any, ctx?: ServerContext) => CallToolResult | Promise<CallToolResult>;
type ToolRegistry = Map<string, { config: ToolConfig; callback: ToolCallback; tool: RegisteredTool }>;
const registerOn = (server: McpServer, name: string, config: ToolConfig, callback: ToolCallback): RegisteredTool =>
	(server.registerTool as unknown as (name: string, config: ToolConfig, callback: ToolCallback) => RegisteredTool)
		.call(server, name, config, callback);

/**
 * Keeps the listed tools equal to the loadout's visible list, in its order. A tool the
 * loadout hides stays registered but disabled: this SDK lists only enabled tools and has no
 * way to list a subset while still running a hidden tool's handler, so a call to it gets
 * the SDK's disabled-tool answer. To append newly visible tools after the listed ones, they
 * are registered again at the end; a tool the session is no longer offered is removed.
 * Each change makes the SDK send `notifications/tools/list_changed` to a connected client.
 */
function registerToolLoader(
	server: McpServer,
	tools: ToolRegistry,
	addContract: (name: string) => void,
	{ loadout, roster }: McpToolLoading,
): void {
	let offered = [...tools.keys()];
	const reregister = (name: string) => {
		const entry = tools.get(name)!;
		entry.tool.remove();
		tools.delete(name);
		tools.set(name, { ...entry, tool: registerOn(server, name, entry.config, entry.callback) });
	};
	const sync = () => {
		const desired = loadout.visible(offered);
		for (const [name, entry] of [...tools]) {
			if (!offered.includes(name) && name !== TOOL_LOADER.name) { entry.tool.remove(); tools.delete(name); }
		}
		const listed = [...tools].filter(([, entry]) => entry.tool.enabled).map(([name]) => name);
		let prefix = 0;
		while (prefix < listed.length && listed[prefix] === desired[prefix]) prefix += 1;
		for (const name of listed.slice(prefix)) if (!desired.includes(name)) tools.get(name)!.tool.disable();
		for (const name of desired.slice(prefix)) {
			const entry = tools.get(name)!;
			if (!entry.tool.enabled || listed.slice(prefix).includes(name)) reregister(name);
		}
		for (const [name, entry] of tools) if (!desired.includes(name) && entry.tool.enabled) entry.tool.disable();
	};
	const loaderConfig: ToolConfig = {
		title: TOOL_LOADER.label,
		description: TOOL_LOADER.description,
		inputSchema: fromJsonSchema(TOOL_LOADER.parameters as JsonSchemaType),
		_meta: { [PLAYER_MCP_PROMPT_SNIPPET_META_KEY]: TOOL_LOADER.promptSnippet },
	};
	const loaderCallback = async (args: { groups: string[] }): Promise<CallToolResult> => {
		const current = await roster?.();
		if (current !== undefined) {
			const names = current.filter((name) => name !== DOCS_TOOL);
			for (const name of names) if (!tools.has(name)) addContract(name);
			offered = [DOCS_TOOL, ...names, ...playerMcpGatewayToolDescriptors.map((tool) => tool.name)];
		}
		const result = loadout.load(args.groups, offered);
		sync();
		return { content: [{ type: "text", text: toolLoadResultText(result) }] };
	};
	tools.set(TOOL_LOADER.name, {
		config: loaderConfig,
		callback: loaderCallback,
		tool: registerOn(server, TOOL_LOADER.name, loaderConfig, loaderCallback),
	});
	sync();
}

/** Isolated stdio management registry. No player session, world connection or remote gateway. */
export function createManagementMcpServer(host: import("@spellkave/tool-contracts/operation").OperationHost,
	profile?: string, services?: WorldManagementServices) {
	const server = new McpServer({ name: "spellkave-management", version: "1" });
	for (const { name, operation: op } of managementDescriptors(services ?? createNodeWorldServices(host, profile))) {
		const handler: PlayerMcpToolHandler = async (_name, args, options) => {
			try {
				const result = await op.run(args as Parameters<typeof op.run>[0], {
					host, config: {}, signal: options?.signal ?? new AbortController().signal,
					...(options?.progress && { progress: options.progress }),
				});
				return { isError: result.kind === "rejected", content: [{ type: "text", text: JSON.stringify(result) }] };
			} catch (error) {
				// Only the request ID leaves a failure. A write may have reached the API, and a retry
				// with the same ID and the same fields replays it, while a new ID could create a
				// second world. The API answers the same ID with other fields with 409.
				const id = (error as { requestId?: unknown } | null)?.requestId;
				const text = typeof id === "string" && /^[a-f0-9]{32}$/.test(id)
					? `Management operation not confirmed. Retry with request_id ${id} and leave every other field unchanged. A changed request is refused with 409.`
					: "Management operation unavailable. No request was sent to the API. Check the sk login and retry.";
				return { isError: true, content: [{ type: "text", text }] };
			}
		};
		registerOn(server, name, { description: op.description, inputSchema: tupleInputSchema(op.parameters as JsonSchemaType) },
			(args, ctx) => callWithContext(handler, name, args, ctx));
	}
	return server;
}
