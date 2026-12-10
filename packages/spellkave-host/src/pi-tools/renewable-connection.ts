/** Keep Pi's registered tool handles stable while replacing an expired transport. */
import type { CallerPiApi, PiToolDefinition } from "./index.ts";
import { SessionClosedError } from "../session-errors.ts";

export class PiConnectionError extends Error {
	constructor(readonly reason: "credential_expired" | "lease_reconnect_failed") {
		super(reason === "credential_expired"
			? "The selected credential expired; ask the owner to renew it."
			: "The connection lease expired and reconnecting failed; check the world connection.");
		this.name = "PiConnectionError";
	}
}

export interface PiConnection {
	refresh(): Promise<string[]>;
	close(): void;
}

/** A host-owned connection, never a provider authentication refresh. */
export interface PiTransport {
	readonly expiresAt: number;
	readonly renewable: boolean;
	refresh(): string[];
	close(): void;
}

export async function createRenewablePiConnection(pi: CallerPiApi, signal: AbortSignal,
	open: (api: CallerPiApi) => Promise<PiTransport>): Promise<PiConnection> {
	let transport: PiTransport | undefined;
	let pending: Promise<string[]> | undefined;
	let closed = false;
	let active: string[] = [];
	let queue = Promise.resolve();
	const definitions = new Map<string, PiToolDefinition>();
	const registered = new Set<string>();
	const listeners = new Set<Parameters<NonNullable<CallerPiApi["on"]>>[1]>();
	const stopObserving = pi.on?.("tool_result", event => {
		for (const listener of listeners) listener(event);
	});
	const closeTransport = () => {
		const previous = transport;
		transport = undefined; active = []; definitions.clear(); listeners.clear();
		previous?.close();
		pi.setActiveTools([]);
	};
	const api: CallerPiApi = {
		on: (_event, handler) => { listeners.add(handler); return () => listeners.delete(handler); },
		setActiveTools(names) { active = names; pi.setActiveTools(names); },
		registerTool(tool) {
			definitions.set(tool.name, tool);
			if (registered.has(tool.name)) return;
			registered.add(tool.name);
			pi.registerTool({ ...tool, execute(id, args, toolSignal) {
				const invocation = queue.then(async () => {
					toolSignal?.throwIfAborted();
					await refresh();
					toolSignal?.throwIfAborted();
					const current = definitions.get(tool.name);
					if (!current || !active.includes(tool.name)) throw new Error("authority_unavailable: current authority no longer offers this tool");
					// Never retry a dispatched operation: its world mutation may have succeeded.
					return current.execute(id, args, toolSignal);
				});
				queue = invocation.then(() => {}, () => {});
				return invocation;
			} });
		},
	};
	async function refreshNow(): Promise<string[]> {
		if (closed || signal.aborted) throw new SessionClosedError("Spellkave session closed.");
		const renewing = !!transport && Date.now() >= transport.expiresAt - (transport.renewable ? 30_000 : 0);
		if (renewing) closeTransport();
		try {
			if (!transport) {
				transport = await open(api);
				if (closed || signal.aborted) { closeTransport(); throw new SessionClosedError("Spellkave session closed."); }
			}
			return transport.refresh();
		} catch (error) {
			closeTransport();
			if (closed || signal.aborted || error instanceof PiConnectionError) throw error;
			if (renewing) throw new PiConnectionError("lease_reconnect_failed");
			throw error;
		}
	}
	function refresh() {
		return pending ??= refreshNow().finally(() => { pending = undefined; });
	}
	const close = () => {
		if (closed) return;
		closed = true; closeTransport();
		if (typeof stopObserving === "function") stopObserving();
		signal.removeEventListener("abort", close);
	};
	signal.addEventListener("abort", close, { once: true });
	try { await refresh(); }
	catch (error) { close(); throw error; }
	return { refresh, close };
}
