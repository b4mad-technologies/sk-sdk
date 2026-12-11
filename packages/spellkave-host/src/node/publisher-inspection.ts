import { OperationError } from "@spellkave/tool-contracts/operation";
import { openWorldBinding } from "../world-binding.ts";
import { createWorldPublisherSqlReader } from "../world-publisher.ts";
import { reportConnectionDiagnostic } from "./connection-diagnostics.ts";
import { localCredentialLeaseDeadline, validateLocalCredential } from "./local-credential.ts";
import { OperatorProfileCredentialError } from "./operator-profile.ts";

/** Explicit target, private credential reader of an operator profile, and setup cancellation. */
export interface PublisherInspectionOptions {
	readonly url: string;
	readonly db: string;
	readonly signal: AbortSignal;
	readonly operatorProfileName: string;
	readonly resolveOperatorCredential: () => string;
}
/** Read-only publisher SQL over one authenticated connection, which the host owns and closes. */
export interface PublisherInspection {
	/** Identity of the connected operator, as returned by the authenticated handshake. */
	readonly identity: string;
	query(sql: string): Promise<Record<string, unknown>[]>;
	close(): void;
}

/** Open a seatless, authenticated connection for publisher reads. Credentials stay in closures. */
export async function openPublisherInspection(options: PublisherInspectionOptions): Promise<PublisherInspection> {
	let token: string;
	try { token = validateLocalCredential(options.resolveOperatorCredential()); }
	catch (error) {
		if (error instanceof OperatorProfileCredentialError) throw error;
		throw new OperationError("configuration", `Cannot resolve the credential of operator profile ${JSON.stringify(options.operatorProfileName)}: credential lookup or validation failed.`);
	}
	// The raw error can carry the endpoint or the bearer, so it is not forwarded.
	const world = await openWorldBinding(options, {
		token, leaseExpiresAt: localCredentialLeaseDeadline(token), readerManifests: [], readyTimeoutMs: 20_000, onDiagnostic: reportConnectionDiagnostic,
	}).catch(() => { throw new OperationError("connection", "Cannot open the operator connection to the world."); });
	const close = () => { options.signal.removeEventListener("abort", close); world.close(); };
	options.signal.addEventListener("abort", close, { once: true });
	if (options.signal.aborted) close();
	try {
		const sql = createWorldPublisherSqlReader(world, { ...options, token });
		return { identity: world.binding.identity, query: text => world.run(() => sql(text)), close };
	} catch {
		close();
		throw new OperationError("connection", "Reading the world requires publisher inspection access.");
	}
}
