import type { SessionBinding } from "../binding";
import {
	attachSessionDaemon,
	type AttachSessionDaemonOptions,
	SessionDaemonClient,
} from "./client";
import { localCredentialLeaseDeadline, validateLocalCredential } from "./local-credential";
import type { Request, Response } from "./protocol";

/** Resolve and probe before each new request; never replay a request already sent. */
export async function attachLocalSessionDaemon(
	resolve: () => { binding: SessionBinding; token: string } | Promise<{ binding: SessionBinding; token: string }>,
	options: AttachSessionDaemonOptions & { now?: () => number } = {},
): Promise<SessionDaemonClient> {
	const { now = Date.now, ...attachOptions } = options;
	let current: SessionDaemonClient;
	let opening: Promise<SessionDaemonClient> | undefined;
	async function renew(): Promise<SessionDaemonClient> {
		const { binding, token } = await resolve();
		const at = now();
		validateLocalCredential(token, at);
		const leaseExpiresAt = localCredentialLeaseDeadline(token, at);
		const client = await attachSessionDaemon(binding, { ...attachOptions, token, leaseExpiresAt });
		current = client;
		return client;
	}
	await renew();
	class LocalClient extends SessionDaemonClient {
		override async request<R = unknown>(request: Request): Promise<Response<R>> {
			// Another host may have started this daemon earlier, so our lease is not
			// its actual deadline. Re-resolve/probe before every new request.
			opening ??= renew().finally(() => { opening = undefined; });
			const client = await opening;
			return client.request<R>(request);
		}
	}
	return new LocalClient(current!.attachment);
}
