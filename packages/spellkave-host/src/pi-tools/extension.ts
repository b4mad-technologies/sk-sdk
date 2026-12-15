import {
	AUTHOR_TOOL_LOADING_ENV, TOOL_CONTRACTS, createToolLoadout, resolveToolLoading, TOOL_LOADER, toolLoadResultText, type ToolLoadout,
} from "@spellkave/tool-contracts";
import { createLocalPiMetricsSink, type CallerPiApi } from "./index.ts";
import { openPiConnection, type PiConnection, type PiConnectionOptions } from "./connection.ts";
import { PiConnectionError } from "./renewable-connection.ts";
import { SessionAuthenticationError } from "../world-binding.ts";
import { OpenSessionTimeoutError } from "../session-errors.ts";
import { resolvePiProfile, resolvePiProfileAsync, type PiProfile, PiProfileError, SeatUnavailable, WorldOwnerRequired, type PiRole } from "./profile.ts";

/** Pi 1.9 structured prompt port; kept structural to avoid a Pi runtime dependency. */
interface RolePromptOptions {
	customPrompt?: string;
	toolSnippets: Record<string, string>;
	toolGuidelines: Record<string, string[]>;
	promptGuidelines: string[];
	hiddenTools: string[];
	sections: Record<string, string>;
}
type Handler = (event: { toolName?: string; systemPromptOptions?: RolePromptOptions }, context: unknown) => unknown;

function rolePrompt(role: PiRole, names: readonly string[], options?: RolePromptOptions) {
	const visible = names.filter(name => !options?.hiddenTools.includes(name));
	const descriptor = (name: string) => name === TOOL_LOADER.name ? TOOL_LOADER : TOOL_CONTRACTS.find(tool => tool.name === name);
	const tools = visible.map(name => {
		const snippet = options?.toolSnippets[name] ?? descriptor(name)?.promptSnippet;
		return `- ${name}${snippet ? `: ${snippet}` : ""}`;
	}).join("\n") || "(none)";
	const rules = [...new Set([
		...visible.flatMap(name => options?.toolGuidelines[name] ?? (name === TOOL_LOADER.name ? [] : TOOL_CONTRACTS.find(tool => tool.name === name)?.promptGuidelines ?? [])),
		...(options?.promptGuidelines ?? []),
		"Use only the available caller-authorized Spellkave tools.",
		"Be concise in your responses.",
	].map(rule => rule.trim()).filter(Boolean))].map(rule => `- ${rule}`).join("\n");
	return {
		customPrompt: role === "AUTHOR"
			? "You are a Spellkave DM and world author. Help the owner inspect, build, and run their world using the available Spellkave tools."
			: "You are a Spellkave player. Help the player observe the world and act through their selected character using the available Spellkave tools.",
		sections: { ...options?.sections, docs: "", tools, rules },
	};
}
/** Structural Pi extension port; no Pi runtime dependency or bundled tools. */
export interface SpellkavePiApi extends CallerPiApi {
	on(event: "tool_result", handler: Parameters<NonNullable<CallerPiApi["on"]>>[1]): unknown;
	on(event: "session_start" | "before_agent_start" | "session_shutdown" | "tool_call", handler: Handler): unknown;
	getActiveTools(): string[];
	registerFlag(name: string, options: { description: string; type: "string" | "boolean"; default?: boolean }): void;
	getFlag(name: string): string | boolean | undefined;
	sendMessage(message: { customType: string; content: string; display: boolean }): void;
}

/** Install a fixed role. Flags are owner configuration, never tool arguments. */
export function installPiExtension(pi: SpellkavePiApi, role: PiRole, dependencies: {
	resolve: (...args: Parameters<typeof resolvePiProfile>) => PiProfile | Promise<PiProfile>;
	open: typeof openPiConnection;
	/** Process environment; read only for the tool loading fallback. */
	env?: Readonly<Record<string, string | undefined>>;
} = {
	resolve: resolvePiProfileAsync,
	open: openPiConnection,
}) {
	pi.registerFlag("sk-profile", { description: "Select a normal sk persona profile", type: "string" });
	pi.registerFlag("sk-metrics", { description: "Opt-in private sizes-only metrics JSONL destination", type: "string" });
	if (role === "AUTHOR") {
		pi.registerFlag("sk-owner", { description: "Opt in to author tools as publisher or assigned world owner", type: "boolean", default: false });
		pi.registerFlag("sk-local-publisher", { description: "Deprecated alias of sk-owner; removed next release", type: "boolean", default: false });
	}
	if (role === "AUTHOR") pi.registerFlag("sk-tool-loading", { description: `AUTHOR tool loading: all (default) or on-demand; else ${AUTHOR_TOOL_LOADING_ENV}`, type: "string" });
	const lifetime = new AbortController();
	let connection: PiConnection | undefined;
	let allowed: string[] = [];
	let pending: Promise<string | undefined> | undefined;
	let lastStatus: string | undefined;
	let profileName: string | undefined;
	let aliasNoticeShown = false;
	// Fixed once per Pi session and kept across reconnects and lease renewals.
	let loadout: ToolLoadout | undefined;
	// Names the transport last offered, before the loadout hides unloaded groups.
	let offered: readonly string[] = [];
	const stringFlag = (name: string) => { const value = pi.getFlag(name); return typeof value === "string" ? value : undefined; };
	function selectLoadout(): ToolLoadout {
		const mode = role === "AUTHOR" ? resolveToolLoading([
			{ value: stringFlag("sk-tool-loading"), source: "--sk-tool-loading" },
			{ value: (dependencies.env ?? process.env)[AUTHOR_TOOL_LOADING_ENV], source: AUTHOR_TOOL_LOADING_ENV },
		]) : "all";
		const selected = createToolLoadout(mode);
		if (mode === "on-demand") pi.registerTool({ ...TOOL_LOADER, async execute(_id, args) {
			const closed = () => new Error("session_closed: the Spellkave session is closed or its connection failed; send another message to reconnect.");
			if (lifetime.signal.aborted || !connection) throw closed();
			// Re-resolve authority first, renewing the lease if due; this publishes the current offer.
			try { await connection.refresh(); }
			catch (error) { throw error instanceof PiConnectionError ? error : closed(); }
			if (lifetime.signal.aborted || !connection) throw closed();
			const result = selected.load((args as { groups: string[] }).groups, offered);
			// The new tools are offered from the next model request on, within the same turn.
			publish(offered);
			return { content: [{ type: "text" as const, text: toolLoadResultText(result) }], details: { ok: true, ...result } };
		} });
		return selected;
	}
	// On-demand only: the one place that sets Pi's active tools and the guard's state, from
	// the transport's latest offer. A Pi readback that differs clears both and fails.
	function publish(names: readonly string[]) {
		offered = names;
		const next = [...loadout!.visible(names)];
		pi.setActiveTools(next);
		const active = pi.getActiveTools();
		if (active.length !== next.length || active.some(name => !next.includes(name))) {
			allowed = []; pi.setActiveTools([]);
			throw new Error("Unsafe tool roster.");
		}
		allowed = next;
	}
	// In mode all the transports talk to Pi directly, exactly as without a loadout.
	const delivery = (selected: ToolLoadout): CallerPiApi => selected.mode === "all" ? pi : {
		on: (event, handler) => pi.on(event, handler),
		registerTool: tool => pi.registerTool(tool),
		setActiveTools: publish,
	};
	async function refresh(): Promise<string | undefined> {
		// On demand, a verified roster stays active while it is re-resolved; failures clear it below.
		if (loadout?.mode !== "on-demand" || !connection) {
			pi.setActiveTools([]);
			allowed = [];
		}
		if (lifetime.signal.aborted) return "Spellkave session closed.";
		if (!loadout) {
			try { loadout = selectLoadout(); }
			catch (error) {
				return `Spellkave tools unavailable: ${(error as Error).message} Ask the owner to fix the tool loading setting and restart pi.`;
			}
		}
		try {
			if (!connection) {
				profileName = stringFlag("sk-profile");
				const profile = await dependencies.resolve(role, profileName);
				profileName = profile.profileName ?? profileName;
				const metrics = stringFlag("sk-metrics");
				if (!aliasNoticeShown && role === "AUTHOR" && pi.getFlag("sk-local-publisher") === true) {
					console.error("--sk-local-publisher is deprecated; use --sk-owner. The alias will be removed next release.");
					aliasNoticeShown = true;
				}
				const options: PiConnectionOptions = { role, profile, signal: lifetime.signal,
					owner: role === "AUTHOR" && (pi.getFlag("sk-owner") === true || pi.getFlag("sk-local-publisher") === true),
					localPublisher: role === "AUTHOR" && pi.getFlag("sk-local-publisher") === true,
					measure: metrics ? createLocalPiMetricsSink(metrics) : undefined };
				connection = await dependencies.open(delivery(loadout), options);
				if (lifetime.signal.aborted) { connection.close(); connection = undefined; return "Spellkave session closed."; }
			}
			const names = await connection.refresh();
			if (loadout.mode === "on-demand") publish(names);
			else allowed = [...names];
			const active = pi.getActiveTools();
			if (active.length !== allowed.length || active.some(name => !allowed.includes(name))) throw new Error("Unsafe tool roster.");
			return allowed.length ? undefined : "No caller-authorized Spellkave tools are available. Ask the owner to check the seat and grants, then send another message.";
		} catch (error) {
			connection?.close(); connection = undefined;
			allowed = []; pi.setActiveTools([]);
			// SDK/transport errors can contain private config: never forward their text.
			if (error instanceof SeatUnavailable || error instanceof PiProfileError || error instanceof WorldOwnerRequired) return error.message;
			const reason = error instanceof PiConnectionError
				? { credential_expired: "the selected credential expired", lease_reconnect_failed: "the connection lease expired and reconnecting failed" }[error.reason]
				: error instanceof SessionAuthenticationError ? "the selected credential is missing or invalid"
				: error instanceof OpenSessionTimeoutError ? "the world connection timed out"
				: "cannot connect to the configured world";
			return `Spellkave tools unavailable${profileName === undefined ? "" : ` for profile ${JSON.stringify(profileName)}`}: ${reason}. Run sk config get-contexts to list profiles; ask the owner to check the selected profile and world, then send another message.`;
		}
	}
	const verify = () => pending ??= refresh().finally(() => { pending = undefined; });
	pi.on("session_start", async () => {
		const status = await verify();
		if (status && status !== lastStatus) pi.sendMessage({ customType: "spellkave-status", content: status, display: true });
		lastStatus = status;
	});
	pi.on("before_agent_start", async event => {
		const status = await verify();
		lastStatus = status;
		// A custom Pi prompt omits its default tools, rules and docs sections.
		// Pi 1.9 consumes mutations of this object, not a returned options field.
		if (event.systemPromptOptions) Object.assign(event.systemPromptOptions, rolePrompt(role, allowed, event.systemPromptOptions));
		if (status) return { message: { customType: "spellkave-status", content: status, display: true } };
	});
	pi.on("tool_call", event => {
		const name = event.toolName ?? "";
		if (allowed.includes(name) && !lifetime.signal.aborted) return undefined;
		// An offered tool of a group that is not loaded: name the group and the loader call.
		const hint = offered.includes(name) && !lifetime.signal.aborted ? loadout?.hiddenToolHint(name) : undefined;
		return { block: true, reason: hint ?? "Only the selected caller-authorized Spellkave tools are available." };
	});
	pi.on("session_shutdown", () => { lifetime.abort(); allowed = []; pi.setActiveTools([]); connection?.close(); connection = undefined; });
}
