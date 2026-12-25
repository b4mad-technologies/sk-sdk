import { reportConnectionDiagnostic } from "./connection-diagnostics.ts";
import { readFileSync } from "node:fs";
import { invokeLiveReducer, reducerRejection, SchemaInventoryError } from "@spellkave/world-client";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { openWorldBinding } from "../world-binding.ts";
import { createWorldPublisherSqlReader } from "../world-publisher.ts";
import { localCredentialLeaseDeadline, validateLocalCredential } from "./local-credential.ts";
import type { PlayerProvisioningClient } from "./player-profile.ts";
import { OperatorProfileCredentialError } from "./operator-profile.ts";
import { persistPrivateCredential } from "./profile-files.ts";

/** Explicit target, private operator credential source and setup cancellation. */
export type PlayerProvisioningOptions = {
	readonly url: string;
	readonly db: string;
	readonly signal: AbortSignal;
} & (
	| { readonly operatorCredentialFile: string; readonly resolveOperatorCredential?: never }
	/** Resolve an existing profile credential privately, outside operation parameters. */
	| { readonly operatorCredentialFile?: never; readonly operatorProfileName: string; readonly resolveOperatorCredential: () => string }
);
/** Narrow provisioning client and its host-owned connection lifetime. */
export interface PlayerProvisioning {
	readonly client: PlayerProvisioningClient;
	close(): void;
}

/** Host-only setup connection; credentials remain captured in private closures. */
export async function openPlayerProvisioning(options: PlayerProvisioningOptions): Promise<PlayerProvisioning> {
	let token: string;
	try {
		token = validateLocalCredential(options.resolveOperatorCredential
			? options.resolveOperatorCredential()
			: readFileSync(options.operatorCredentialFile, "utf8").trim());
	} catch (error) {
		if (error instanceof OperatorProfileCredentialError) throw error;
		throw new OperationError("configuration", options.resolveOperatorCredential
		? `Cannot resolve the credential of operator profile ${JSON.stringify(options.operatorProfileName)}: credential lookup or validation failed.`
		: "Cannot read an operator bearer from the explicit credential file."); }
	const world = await openWorldBinding(options, {
		token, leaseExpiresAt: localCredentialLeaseDeadline(token), readerManifests: [], readyTimeoutMs: 20_000, onDiagnostic: reportConnectionDiagnostic,
	}).catch((error: unknown) => {
		// Inventory diagnostics are local validation messages; omit the endpoint
		// (which may contain URL credentials) and redact the bearer defensively.
		const detail = error instanceof SchemaInventoryError
			? ` ${error.message.replace(/: (?:https?|wss?):\/\/\S+$/, "").replaceAll(token, "[redacted]")}`
			: "";
		throw new OperationError("connection", `Cannot open the operator setup connection.${detail}`);
	});
	const close = () => world.close();
	options.signal.addEventListener("abort", close, { once: true });
	if (options.signal.aborted) close();
	try {
		const sql = createWorldPublisherSqlReader(world, { ...options, token });
		return { close() { options.signal.removeEventListener("abort", close); close(); }, client: {
			async lookup(body) {
				try {
					return await world.run(async () => {
						const key = `${body.slice(0, body.indexOf("/"))}:${body}`.replaceAll("'", "''");
						const entities = await sql(`SELECT entity_id FROM manifest_authored_entity WHERE manifest_key = '${key}'`);
						if (entities.length === 0) return { rejected: "body_not_found" as const };
						if (entities.length !== 1) return { rejected: "ambiguous_body" as const };
						const entity = decimalId(entities[0]!.entity_id);
						const actors = await sql(`SELECT actor_id FROM actor WHERE current_body = ${entity}`);
						if (actors.length === 0) return { rejected: "not_actor_body" as const };
						if (actors.length !== 1) return { rejected: "ambiguous_body" as const };
						return { actor: decimalId(actors[0]!.actor_id), bodyId: entity };
					});
				} catch { throw new OperationError("connection", "Cannot resolve the authored body using operator access."); }
			},
			async mint() {
				try {
					const url = new URL(options.url.replace(/^ws:/, "http:").replace(/^wss:/, "https:"));
					url.pathname = "/v1/identity";
					const response = await fetch(url, { method: "POST", signal: AbortSignal.any([options.signal, world.signal, AbortSignal.timeout(10_000)]) });
					if (!response.ok) throw new Error();
					const minted = await response.json() as { identity?: unknown; token?: unknown };
					if (typeof minted.identity !== "string" || !/^[0-9a-f]{64}$/i.test(minted.identity) || typeof minted.token !== "string") throw new Error();
					const bearer = validateLocalCredential(minted.token);
					world.assertOpen();
					let discard: (() => void) | undefined;
					return { identity: minted.identity,
						persist(path: string) {
							if (discard) throw new OperationError("filesystem", "Credential already persisted.");
							discard = persistPrivateCredential(path, bearer);
						},
						discard() { discard?.(); discard = undefined; },
					};
				} catch { throw new OperationError("connection", "Cannot mint a player identity on the explicit world node."); }
			},
			async bind(actor, identity) {
				try {
					await world.run(() => invokeLiveReducer(world.session.conn, "rBindActorIdentity", {
						actorId: BigInt(actor), identityHex: identity, role: "primary", provenance: "person",
					}));
					return "bound";
				} catch (error) {
					const refusal = reducerRejection(error);
					return refusal && refusal.host_code !== "not_connected" ? "rejected" : "unobserved";
				}
			},
		} };
	} catch {
		options.signal.removeEventListener("abort", close); close();
		throw new OperationError("connection", "Operator setup requires publisher inspection access.");
	}
}

function decimalId(value: unknown): string {
	if ((typeof value !== "bigint" && !(typeof value === "number" && Number.isSafeInteger(value))) || BigInt(value) < 0n || BigInt(value) > 0xffffffffffffffffn) throw new Error();
	return String(value);
}
