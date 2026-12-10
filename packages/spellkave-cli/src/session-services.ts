import { readdirSync } from "node:fs";
import { join } from "node:path";
import { attachSessionDaemon, runtimeDir, sendSessionRequest, SessionDaemonTransportError, type AttachSessionDaemonOptions } from "@spellkave/host/node";
import { OperationError } from "@spellkave/tool-contracts/operation";
import type { SessionBinding } from "@spellkave/host";
import type { SessionEventsAttachment, SessionManagementServices } from "./session-operations.ts";

/** Read inventory and send protocol requests only; never start, kill or remove a daemon. */
export function createNodeSessionServices(): SessionManagementServices {
	return {
		inventory() {
			try {
				return readdirSync(runtimeDir()).filter(name => /^session-.+\.sock$/.test(name)).sort()
					.map(name => ({ hash: name.slice("session-".length, -".sock".length), socket: join(runtimeDir(), name) }));
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
				throw new OperationError("filesystem", "Cannot read the session socket inventory.", { cause: error });
			}
		},
		async request(socket, op, signal) {
			try { return await sendSessionRequest(socket, { id: 1, op }, { signal }); }
			catch (error) {
				if (error instanceof SessionDaemonTransportError && (error.transportCode === "ENOENT" || error.transportCode === "ECONNREFUSED")) return "stale";
				throw error;
			}
		},
	};
}

/** Attach to a held session; disposal cancels local requests without sending shutdown. */
export async function openNodeSessionEvents(binding: SessionBinding, options: AttachSessionDaemonOptions, signal: AbortSignal): Promise<SessionEventsAttachment> {
	try {
		const attached = await attachSessionDaemon(binding, options);
		const lifetime = new AbortController();
		return {
			client: { drain(requestSignal) { return sendSessionRequest(attached.attachment.socketPath, { id: 1, op: "drain_pushes" }, { signal: AbortSignal.any([signal, requestSignal, lifetime.signal]) }); } },
			close() { lifetime.abort(); },
		};
	} catch (error) { throw new OperationError(signal.aborted ? "aborted" : "connection", error instanceof Error ? error.message : String(error), { cause: error }); }
}

/** A PLAYER one-shot owns only its local request attachment, leaving the daemon alive. */
export async function openNodePlayerSession(binding: SessionBinding, options: AttachSessionDaemonOptions, signal: AbortSignal): Promise<import("./orchestration-operations.ts").PlayerSessionAttachment> {
	const attached = await attachSessionDaemon(binding, options);
	const lifetime = new AbortController();
	return {
		invoke(tool, args, requestSignal) { return sendSessionRequest(attached.attachment.socketPath, { id: 1, op: "invoke", tool, args }, { signal: AbortSignal.any([signal, requestSignal, lifetime.signal]) }); },
		close() { lifetime.abort(); },
	};
}
