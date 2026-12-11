import {
	AUTHOR_TOOL_LOADING_ENV, createToolLoadout, resolveToolLoading, TOOL_LOADER, toolLoadResultText, type ToolLoadout,
} from "@spellkave/tool-contracts";
import { createLocalPiMetricsSink, type CallerPiApi } from "./index.ts";
import { openPiConnection, type PiConnection, type PiConnectionOptions } from "./connection.ts";
import { PiConnectionError } from "./renewable-connection.ts";
import { SessionAuthenticationError } from "../world-binding.ts";
import { OpenSessionTimeoutError } from "../session-errors.ts";
import { resolvePiProfile, SeatUnavailable, type PiRole } from "./profile.ts";

type Handler = (event: { toolName?: string }, context: unknown) => unknown;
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
	resolve: typeof resolvePiProfile;
	open: typeof openPiConnection;
	/** Process environment; read only for the tool loading fallback. */
	env?: Readonly<Record<string, string | undefined>>;
} = {
	resolve: resolvePiProfile,
	open: openPiConnection,
}) {
	pi.registerFlag("sk-profile", { description: "Select a normal sk persona profile", type: "string" });
	pi.registerFlag("sk-metrics", { description: "Opt-in private sizes-only metrics JSONL destination", type: "string" });
	if (role === "AUTHOR") pi.registerFlag("sk-local-publisher", { description: "Opt in to publisher tools on loopback HTTP only", type: "boolean", default: false });
	if (role === "AUTHOR") pi.registerFlag("sk-tool-loading", { description: `AUTHOR tool loading: all (default) or on-demand; else ${AUTHOR_TOOL_LOADING_ENV}`, type: "string" });
	const lifetime = new AbortController();
	let connection: PiConnection | undefined;
	let allowed: string[] = [];
	let pending: Promise<string | undefined> | undefined;
	let lastStatus: string | undefined;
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
			if (lifetime.signal.aborted || !connection) throw new Error("session_closed: Spellkave session closed");
			const result = selected.load((args as { groups: string[] }).groups, offered);
			// The new tools are offered from the next model request on, within the same turn.
			allowed = [...selected.visible(offered)];
			pi.setActiveTools(allowed);
			return { content: [{ type: "text" as const, text: toolLoadResultText(result) }], details: { ok: true, ...result } };
		} });
		return selected;
	}
	// In mode all the transports talk to Pi directly, exactly as without a loadout.
	const delivery = (selected: ToolLoadout): CallerPiApi => selected.mode === "all" ? pi : {
		on: (event, handler) => pi.on(event, handler),
		registerTool: tool => pi.registerTool(tool),
		setActiveTools(names) { offered = names; pi.setActiveTools([...selected.visible(names)]); },
	};
	async function refresh(): Promise<string | undefined> {
		pi.setActiveTools([]);
		allowed = [];
		if (lifetime.signal.aborted) return "Spellkave session closed.";
		if (!loadout) {
			try { loadout = selectLoadout(); }
			catch (error) {
				return `Spellkave tools unavailable: ${(error as Error).message} Ask the owner to fix the tool loading setting and restart pi.`;
			}
		}
		try {
			if (!connection) {
				const profile = dependencies.resolve(role, stringFlag("sk-profile"));
				const metrics = stringFlag("sk-metrics");
				const options: PiConnectionOptions = { role, profile, signal: lifetime.signal,
					localPublisher: role === "AUTHOR" && pi.getFlag("sk-local-publisher") === true,
					measure: metrics ? createLocalPiMetricsSink(metrics) : undefined };
				connection = await dependencies.open(delivery(loadout), options);
				if (lifetime.signal.aborted) { connection.close(); connection = undefined; return "Spellkave session closed."; }
			}
			allowed = [...loadout.visible(await connection.refresh())];
			const active = pi.getActiveTools();
			if (active.length !== allowed.length || active.some(name => !allowed.includes(name))) throw new Error("Unsafe tool roster.");
			return allowed.length ? undefined : "No caller-authorized Spellkave tools are available. Ask the owner to check the seat and grants, then send another message.";
		} catch (error) {
			connection?.close(); connection = undefined;
			allowed = []; pi.setActiveTools([]);
			// SDK/transport errors can contain private config: never forward their text.
			if (error instanceof SeatUnavailable) return error.message;
			const reason = error instanceof PiConnectionError
				? { credential_expired: "the selected credential expired", lease_reconnect_failed: "the connection lease expired and reconnecting failed" }[error.reason]
				: error instanceof SessionAuthenticationError ? "the selected credential is missing or invalid"
				: error instanceof OpenSessionTimeoutError ? "the world connection timed out"
				: "the selected profile or world connection could not be opened";
			return `Spellkave tools unavailable: ${reason}. Ask the owner to check the selected sk profile and world, then send another message.`;
		}
	}
	const verify = () => pending ??= refresh().finally(() => { pending = undefined; });
	pi.on("session_start", async () => {
		const status = await verify();
		if (status && status !== lastStatus) pi.sendMessage({ customType: "spellkave-status", content: status, display: true });
		lastStatus = status;
	});
	pi.on("before_agent_start", async () => {
		const status = await verify();
		lastStatus = status;
		if (status) return { message: { customType: "spellkave-status", content: status, display: true } };
	});
	pi.on("tool_call", event => allowed.includes(event.toolName ?? "") && !lifetime.signal.aborted ? undefined
		: { block: true, reason: "Only the selected caller-authorized Spellkave tools are available." });
	pi.on("session_shutdown", () => { lifetime.abort(); allowed = []; pi.setActiveTools([]); connection?.close(); connection = undefined; });
}
