import { Type } from "typebox";
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";

/** A daemon protocol response, without a transport or process handle. */
export type SessionReply =
	| { readonly ok: true; readonly result: unknown; readonly pushes?: readonly unknown[] }
	| { readonly ok: false; readonly error: { readonly code?: string; readonly message: string } };
/** One inventory entry; listing never attaches, spawns, deletes or signals. */
export interface SessionSocket { readonly hash: string; readonly socket: string }
/** Explicit management ports. Only missing/refused sockets return stale. */
export interface SessionManagementServices {
	inventory(): readonly SessionSocket[] | Promise<readonly SessionSocket[]>;
	request(socket: string, operation: "status" | "shutdown", signal: AbortSignal): Promise<SessionReply | "stale">;
}
/** Local attachment grant. Closing it releases this invocation, not the held PLAYER session. */
export interface SessionEventsClient { drain(signal: AbortSignal): Promise<SessionReply> }
/** Host-owned local attachment; close must never shut down the daemon. */
export interface SessionEventsAttachment { readonly client: SessionEventsClient; close(): void | Promise<void> }
/** Renderable management rows, retained even when a batch stop fails. */
export interface SessionManagementResult { readonly rows: readonly Record<string, unknown>[] }
/** A failed management batch retains every attempted socket's result. */
export class SessionManagementError extends OperationError {
	constructor(readonly result: SessionManagementResult) {
		super("connection", "One or more session requests failed.");
	}
}
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function aborted(signal: AbortSignal): void {
	if (signal.aborted) throw new OperationError("aborted", "Session operation was cancelled.");
}
/** Build read-only inventory and explicit daemon shutdown operations over injected ports. */
export function createSessionOperations(services: SessionManagementServices) {
	return {
		list: defineOperation({ world: "none", name: "session-list", description: "List held PLAYER session daemons", parameters: Type.Object({}),
			async run(_params, { signal }) {
				const rows: Record<string, unknown>[] = [];
				for (const entry of await services.inventory()) {
					aborted(signal);
					try {
						const reply = await services.request(entry.socket, "status", signal); aborted(signal);
						rows.push(reply === "stale" ? { kind: "session", status: "stale", ...entry }
							: reply.ok ? { kind: "session", status: "live", ...entry, ...(reply.result as Record<string, unknown>) }
							: { kind: "session", status: "error", ...entry, error: reply.error });
					} catch (error) { aborted(signal); rows.push({ kind: "session", status: "error", ...entry, message: message(error) }); }
				}
				if (rows.some(row => row.status === "error")) throw new SessionManagementError({ rows });
				return { kind: "ok", value: { rows } };
			} }),
		stop: defineOperation({ world: "none", name: "session-stop", description: "Explicitly stop selected PLAYER session daemons", parameters: Type.Object({ sockets: Type.Optional(Type.Array(Type.String())) }),
			async run({ sockets }, { signal }) {
				const selected = sockets ?? (await services.inventory()).map(entry => entry.socket);
				const rows: Record<string, unknown>[] = [];
				for (const socket of selected) {
					aborted(signal);
					try {
						const reply = await services.request(socket, "shutdown", signal); aborted(signal);
						rows.push({ kind: "session", status: reply === "stale" ? "stale" : reply.ok ? "stopped" : "error", socket,
							...(reply !== "stale" && !reply.ok ? { error: reply.error } : {}) });
					} catch (error) { aborted(signal); rows.push({ kind: "session", status: "error", socket, message: message(error) }); }
				}
				const result = { rows };
				if (rows.some(row => row.status === "error")) throw new SessionManagementError(result);
				return { kind: "ok", value: result };
			} }),
	};
}
/** Drain pending events from the host's session grant; acquisition and disposal stay outside the body. */
export const drainSessionEvents = defineOperation({ world: "session", name: "events-drain", description: "Drain pending PLAYER session events", parameters: Type.Object({}),
	async run(_params, { world, signal }: import("@spellkave/tool-contracts/operation").OperationContext<"session", SessionEventsClient>) {
		let reply: SessionReply;
		try { reply = await world.client.drain(signal); }
		catch (error) { aborted(signal); throw new OperationError("connection", message(error), { cause: error }); }
		aborted(signal);
		if (!reply.ok) throw new OperationError(reply.error.code === "tool_error" ? "connection" : "configuration", reply.error.message);
		return { kind: "ok", value: { pushes: reply.pushes ?? [] } };
	} });
