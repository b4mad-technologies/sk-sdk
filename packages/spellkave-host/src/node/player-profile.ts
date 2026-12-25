import { type Static, Type } from "typebox";
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { serializePersonaProfile, validateProfileName } from "@spellkave/world-client";

/** Resolved file destinations and explicit world/body inputs for player creation. */
export const playerProfileParameters = Type.Object({
	name: Type.String({ minLength: 1 }),
	url: Type.String({ minLength: 1 }),
	db: Type.String({ minLength: 1 }),
	body: Type.String({ pattern: "^[a-z0-9_]+/[A-Za-z0-9_./-]+$" }),
	credential_file: Type.String({ minLength: 1 }),
	profile_file: Type.String({ minLength: 1 }),
}, { additionalProperties: false });

/** Validated parameters shared by direct callers and the core CLI adapter. */
export type PlayerProfileParameters = Static<typeof playerProfileParameters>;
/**
 * Exact actor resolution or a closed authored-body lookup refusal. `bodyId` is
 * the body's entity id, the id PLAYER commands take with --actor.
 */
export type PlayerLookup = { readonly actor: string; readonly bodyId?: string } | { readonly rejected: "body_not_found" | "not_actor_body" | "ambiguous_body" };
/** Host-owned authority and minting. No bearer crosses the operation boundary. */
export interface PlayerProvisioningClient {
	lookup(body: string): Promise<PlayerLookup>;
	mint(): Promise<{ readonly identity: string; persist(path: string): void; discard(): void }>;
	bind(actor: string, identity: string): Promise<"bound" | "rejected" | "unobserved">;
}

/** Local preflight is repeated for callers that import the operation directly. */
export function playerProfileCollision(paths: { profile: string; credential: string }, host: { exists(path: string): boolean }): boolean {
	return host.exists(paths.profile) || host.exists(paths.credential);
}

/** Create a player persona through a host-owned per-call provisioning grant. */
export const createPlayerProfile = defineOperation({
	name: "create-player", description: "Create a player persona for an existing authored body", world: "per-call",
	parameters: playerProfileParameters,
	rejections: ["destination_exists", "body_not_found", "not_actor_body", "ambiguous_body", "binding_rejected"] as const,
	async run(params, ctx: import("@spellkave/tool-contracts/operation").OperationContext<"per-call", PlayerProvisioningClient>) {
		try { validateProfileName(params.name); } catch { throw new OperationError("configuration", "Invalid profile name."); }
		const paths = { profile: params.profile_file, credential: params.credential_file };
		if (playerProfileCollision(paths, ctx.host)) return { kind: "rejected", code: "destination_exists", message: "Profile or credential destination already exists." };
		if (ctx.world.connection.url !== params.url || ctx.world.connection.db !== params.db)
			throw new OperationError("configuration", "Provisioning grant does not match the explicit target.");
		const client = ctx.world.client;
		const lookup = await client.lookup(params.body);
		if ("rejected" in lookup) return { kind: "rejected", code: lookup.rejected, message: "Body must resolve to exactly one existing actor." };
		if (ctx.signal.aborted) throw new OperationError("aborted", "Player creation aborted before minting.");
		const minted = await client.mint();
		minted.persist(paths.credential);
		const recovery = `Credential retained at ${paths.credential}. Verify the binding, then write the profile or delete the credential file and retry.`;
		let bound: "bound" | "rejected" | "unobserved";
		try { bound = await client.bind(lookup.actor, minted.identity); }
		catch { throw new OperationError("connection", `Binding state is unknown. ${recovery}`); }
		if (bound === "rejected") {
			minted.discard();
			return { kind: "rejected", code: "binding_rejected", message: "Operator binding was refused; the new credential was removed." };
		}
		if (bound === "unobserved") throw new OperationError("connection", `Binding state is unknown. ${recovery}`);
		try {
			ctx.host.writeFile(paths.profile, serializePersonaProfile({
				connection: { url: params.url, db: params.db },
				identity: { role: "player", in_world_self: params.body, credential: { kind: "file", path: paths.credential } }, defaults: {},
			}), { exclusive: true });
		} catch { throw new OperationError("filesystem", `Binding succeeded but profile creation failed. ${recovery}`); }
		return { kind: "ok", value: { name: params.name, body: params.body, actor_id: lookup.actor,
			...(lookup.bodyId === undefined ? {} : { body_id: lookup.bodyId }), identity: minted.identity, ...paths } };
	},
});
