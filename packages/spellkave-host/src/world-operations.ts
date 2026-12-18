import { refusals, type ProvisionResponse } from "./node/provision-wire.ts";
import { Type } from "typebox";
import { defineOperation, isOperationError, OperationError, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import { validateProfileName, type PersonaProfile } from "@spellkave/world-client/profiles";

/** Authority reported by the authenticated world, independent of profile role labels. */
export type WorldRole = "owner" | "publisher" | "neither";
/** Public world target without credentials. */
export interface WorldAddress { url: string; db: string }
/** Observed reset metadata; counters remain exact decimal strings in every output format. */
export interface WorldResetResult { previous_reset_count: string; reset_count: string; last_reset_at: string | null; reset_count_matches_expected: boolean; message?: string }
/** Fixed diagnostics survive the local inventory's per-profile error boundary. */
export class WorldRefreshRefused extends OperationError {
	constructor(reason: "target" | "network" | "revoked" | "other") {
		super("connection", {
			target: "Login refresh refused. Sign in again with sk login using the world URL as --audience.",
			network: "Cannot reach the login provider. Check the network and retry.",
			revoked: "Login grant expired or was revoked. Sign in again with sk login.",
			other: "Login refresh refused. Check your login with the provider.",
		}[reason]);
	}
}
/** A world refusal returned as an operation rejection, separate from usage and transport failures. */
export class WorldResetRefused extends Error {
	constructor(readonly code: "not_world_admin" | "reset_transaction_aborted" | "reset_refused", message: string) {
		super(message);
		this.name = "WorldResetRefused";
	}
}
/** Host effects own private credentials and each short-lived connection. No bearer enters a result. */
export interface WorldManagementServices {
	login(): { url: string; identity: PersonaProfile["identity"]; login: NonNullable<PersonaProfile["login"]> } | undefined;
	requestWorld?(signal: AbortSignal): Promise<ProvisionResponse>;
	names(): string[];
	read(name: string): PersonaProfile | undefined;
	/** Rechecks the destination before an exclusive create or atomic update. */
	write(name: string, profile: PersonaProfile): void;
	inspect(name: string, signal: AbortSignal): Promise<WorldRole>;
	reset(name: string, expected: WorldAddress, signal: AbortSignal): Promise<WorldResetResult>;
}
function validName(name: string) {
	try { validateProfileName(name); } catch { throw new OperationError("configuration", "Invalid profile name; choose a name without path separators or '..'."); }
}
/** Refuse a conflicting profile before persistence or reset acquisition. */
export function assertWorldDestination(name: string, current: PersonaProfile | undefined, target: WorldAddress) {
	if (current && (current.connection.url !== target.url || current.connection.db !== target.db))
		throw new OperationError("configuration", `Profile '${name}' points to another URL or database; choose another --profile name.`);
}
/** Validate the connection target independently of the login's issuer and audience. */
function validWorldUrl(value: string) {
	try {
		const url = new URL(value);
		// Check the written authority too: URL parsing normalizes aliases such as 127.1.
		const authority = /^[a-z]+:\/\/([^/\\?#]*)/i.exec(value)?.[1];
		const loopback = /^(127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?$/i.test(authority ?? "");
		if (!authority || authority.includes("@") || url.username || url.password || /[?#]/.test(value)
			|| (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))) throw new Error();
	} catch {
		throw new OperationError("configuration", "World URL must use HTTPS or HTTP on 127.0.0.1, localhost or [::1], without credentials, query or fragment.");
	}
}
/** Only these operations may be offered by a dedicated local management MCP host. */
export function managementOperations(services: Pick<WorldManagementServices, "requestWorld">) {
	return {
		create: defineOperation({
			name: "world-create", world: "none", rejections: refusals,
			description: "Request one owned test world as the signed-in developer. Production creation requires an operator.",
			parameters: Type.Object({ target: Type.Union([Type.Literal("test"), Type.Literal("prod")]) }, { additionalProperties: false }),
			async run({ target }, { signal }) {
				if (target !== "test" || !services.requestWorld)
					return { kind: "rejected" as const, code: "disabled" as const, message: "Self-service is disabled. Ask the operator to provision a world." };
				const result = await services.requestWorld(signal);
				if ("error" in result) {
					if (result.error === "unavailable") throw new OperationError("connection", "Admission unavailable. Retry with the same profile.");
					return { kind: "rejected" as const, code: result.error, message: "Creation refused. Check membership and capacity with the operator." };
				}
				return { kind: "ok" as const, value: result };
			},
		}),
	};
}

/** Profile management follows login/config: operations shared by hosts, with no agent roster entry. */
export function createWorldOperations(services: WorldManagementServices) {
	return {
		...managementOperations(services),
		add: defineOperation({ name: "world-add", description: "Add a hosted world using the current login", world: "none",
			parameters: Type.Object({ database: Type.String({ minLength: 1 }), profile: Type.Optional(Type.String({ minLength: 1 })), url: Type.Optional(Type.String({ minLength: 1 })) }, { additionalProperties: false }),
			async run({ database, profile, url }, { signal }): Promise<OperationOutcome<WorldAddress & { profile: string } & (
				{ reachable: true; role: WorldRole; world_admin: boolean } | { reachable: false; message: string }
			)>> {
				const name = profile ?? database;
				validName(name);
				const login = services.login();
				if (!login) throw new OperationError("configuration", "sign in first: sk login");
				const connection = { url: url ?? login.url, db: database };
				validWorldUrl(connection.url);
				const current = services.read(name);
				assertWorldDestination(name, current, connection);
				services.write(name, { connection, identity: { ...current?.identity, credential: login.identity.credential }, defaults: current?.defaults ?? {}, login: login.login });
				try {
					const role = await services.inspect(name, signal);
					return { kind: "ok", value: { profile: name, ...connection, reachable: true, role, world_admin: role !== "neither" } };
				} catch (error) {
					if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
					if (!isOperationError(error) || error.reason !== "connection") throw error;
					return { kind: "ok", value: { profile: name, ...connection, reachable: false,
						message: error instanceof WorldRefreshRefused ? error.message : "profile saved; world unreachable: check the database name with the operator" } };
				}
			},
		}),
		list: defineOperation({ name: "world-list", description: "List world profiles and caller authority", world: "none", parameters: Type.Object({}, { additionalProperties: false }),
			async run(_params, { signal }) {
				const worlds: ({ profile: string; url?: string; db?: string; reachable: boolean; role?: WorldRole; world_admin?: boolean; message?: string })[] = [];
				for (const profile of services.names()) {
					if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
					let address: WorldAddress | undefined;
					try {
						const current = services.read(profile);
						if (!current?.connection.url || !current.connection.db) throw new Error();
						address = current.connection;
						const role = await services.inspect(profile, signal);
						worlds.push({ profile, url: address.url, db: address.db, reachable: true, role, world_admin: role !== "neither" });
					} catch (error) {
						if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
						worlds.push({ profile, ...(address ? { url: address.url, db: address.db } : {}), reachable: false, message: error instanceof WorldRefreshRefused ? error.message : "unreachable world; check the profile and connection" });
					}
				}
				return { kind: "ok", value: { worlds } };
			},
		}),
		reset: defineOperation({ name: "world-reset", description: "Reset a world after confirming its exact database name", world: "none",
			rejections: ["not_world_admin", "reset_transaction_aborted", "reset_refused"] as const,
			parameters: Type.Object({ profile: Type.String({ minLength: 1 }), confirm: Type.String({ minLength: 1 }) }, { additionalProperties: false }),
			async run({ profile, confirm }, { signal }) {
				validName(profile);
				const current = services.read(profile);
				if (!current) throw new OperationError("configuration", `No profile named '${profile}'; run sk world list.`);
				if (confirm !== current.connection.db) throw new OperationError("configuration", "--confirm must equal the profile's database exactly; ask the operator for the exact name.");
				try {
					const result = await services.reset(profile, current.connection, signal);
					return { kind: "ok", value: { profile, url: current.connection.url, db: current.connection.db, ...result } };
				} catch (error) {
					if (error instanceof WorldResetRefused) return { kind: "rejected", code: error.code, message: error.message };
					throw error;
				}
			},
		}),
	};
}
