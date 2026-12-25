import { resolve } from "node:path";
import { Type } from "typebox";
import { Check } from "typebox/value";
import { operationVerb, type SkNode, type SkContext } from "@spellkave/cli-plugin";
import { isOperationError, isToolArgumentValidationError, OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError, type OperationHost, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import type { Static } from "typebox";
import {
	createAuthorProfile, createPlayerProfile, openPlayerProvisioning, playerProfileCollision, playerOperatorContext, playerOperatorProfile,
	playerProfileDestinations, authorProfileDestinations, playerProfileParameters, type PlayerProvisioningOptions, type PlayerProvisioning,
} from "@spellkave/host/node";
import { deriveFlags, parseToolArgs } from "./args.ts";

const playerParameters = Type.Object({ ...Type.Omit(playerProfileParameters, ["profile_file", "credential_file", "url", "db"]).properties,
	url: Type.Optional(Type.String({ minLength: 1 })),
	db: Type.Optional(Type.String({ minLength: 1 })),
	operator_profile: Type.Optional(Type.String({ minLength: 1 })),
	credential_file: Type.Optional(Type.String({ minLength: 1 })),
	operator_credential_file: Type.Optional(Type.String({ minLength: 1 })),
}, { additionalProperties: false });

export const PLAYER_CREATE_HELP = [
	"sk player create <name> --body <bundle/key> [--operator-profile <name>] [--credential-file <path>]",
	"Uses the selected AUTHOR context when --operator-profile is omitted; announces it on stderr.",
	"Alias of sk config create-player. Never prints bearer credentials.",
	"Prints actor_id and body_id; PLAYER commands take body_id with --actor.",
].join("\n");

export const PROFILE_CREATE_HELP = [
	"sk config create-player <name> --body <bundle/key> --operator-profile <name> [--credential-file <path>]",
	"sk config create-player <name> --url <url> --db <db> --body <bundle/key> --operator-credential-file <path> [--credential-file <path>]",
	"sk config create-author <name> --url <url> --db <db> --credential-file <path>",
	"Creates a persona profile without selecting a context. Existing destinations are refused.",
	"create-player prints actor_id and body_id; PLAYER commands take body_id with --actor.",
].join("\n");

/** Parsed invocation or a typed local refusal, before opening any provisioning grant. */
export type PreparedProfileCreate =
	| { readonly kind: "invocation"; readonly params: unknown; readonly notice?: string; readonly verb: Extract<SkNode, { kind: "verb" }> }
	| { readonly kind: "outcome"; readonly name: string; readonly notice?: string; readonly outcome: OperationOutcome<never, "destination_exists"> };

class ProfilePortError extends OperationError {
	constructor(stage: string, cause: unknown) {
		super(stage === "persist" || stage === "discard" ? "filesystem" : "connection", `Profile provisioning failed at ${stage}.`, { cause });
	}
}
function profileErrorRenderer(name: string) {
	return (error: OperationError | ToolArgumentValidationError | ToolCapabilityUnavailableError, { out }: SkContext) => {
		if (error instanceof ProfilePortError) { out.record({ kind: "error", scope: "infra", message: error.message }); return; }
		// Preserve the existing profile-operation diagnostic presentation.
		const issues = isToolArgumentValidationError(error) ? error.issues : undefined;
		const usage = isToolArgumentValidationError(error) || (isOperationError(error) && error.reason === "configuration");
		const message = issues?.length ? `${error.message} ${issues.map(issue => `${issue.path || "/"} ${issue.message}`).join("; ")}` : error.message;
		out.record({ kind: "error", scope: usage ? "usage" : "infra", command: name, message,
			...(issues === undefined ? {} : { issues }), ...(isOperationError(error) ? { reason: error.reason } : {}),
			...(error instanceof ToolCapabilityUnavailableError ? { code: error.code, capability: error.capability } : {}),
		});
	};
}
function provisioningFailure(stage: string, error: unknown, trusted: boolean): never {
	if (trusted && isOperationError(error)) throw error;
	throw new ProfilePortError(stage, error);
}
async function guardedProvisioning(open: (options: PlayerProvisioningOptions) => Promise<PlayerProvisioning>, options: PlayerProvisioningOptions): Promise<PlayerProvisioning> {
	const trusted = open === openPlayerProvisioning;
	const asyncStage = async <T>(stage: string, work: () => T | Promise<T>): Promise<T> => {
		try { return await work(); } catch (error) { return provisioningFailure(stage, error, trusted); }
	};
	const provision = await asyncStage("open", () => open(options));
	return { close: () => asyncStage("close", () => provision.close()), client: {
		lookup: body => asyncStage("lookup", () => provision.client.lookup(body)),
		async mint() {
			const minted = await asyncStage("mint", () => provision.client.mint());
			return { identity: minted.identity,
				persist(path) { try { minted.persist(path); } catch (error) { provisioningFailure("persist", error, trusted); } },
				discard() { try { minted.discard(); } catch (error) { provisioningFailure("discard", error, trusted); } },
			};
		},
		bind: (actor, identity) => asyncStage("bind", () => provision.client.bind(actor, identity)),
	} };
}

/** Parse profile CLI arguments and supply host-owned acquisition; never render or return a status. */
export function prepareProfileCreate(
	verb: "create-player" | "create-author", argv: string[], host: OperationHost,
	open: (options: PlayerProvisioningOptions) => Promise<PlayerProvisioning> = openPlayerProvisioning,
	useContext = false,
): PreparedProfileCreate {
	if (verb === "create-author") {
		const schema = Type.Omit(createAuthorProfile.parameters, ["profile_file"]);
		const args = parseToolArgs(deriveFlags(schema), argv, ["name"]) as Static<typeof schema>;
		if (!Check(schema, args)) throw new OperationError("configuration", "Invalid create-author arguments; see sk help config.");
		const paths = authorProfileDestinations(args, host.env, host.cwd);
		return { kind: "invocation", params: { ...args, profile_file: paths.profile, credential_file: paths.credential }, verb: operationVerb(createAuthorProfile) };
	}
	const args = parseToolArgs(deriveFlags(playerParameters), argv, ["name"]) as Static<typeof playerParameters>;
	if (!Check(playerParameters, args)) throw new OperationError("configuration", "Invalid create-player arguments; see sk help config.");
	const { operator_credential_file, operator_profile, url, db, ...player } = args;
	if (operator_profile !== undefined && (url !== undefined || db !== undefined || operator_credential_file !== undefined))
		throw new OperationError("configuration", "--operator-profile is mutually exclusive with --url, --db, and --operator-credential-file.");
	let profileName = operator_profile, notice: string | undefined;
	if (useContext && profileName === undefined) {
		if (url !== undefined || db !== undefined || operator_credential_file !== undefined)
			throw new OperationError("configuration", "sk player create requires --operator-profile or a selected AUTHOR context; use sk config create-player for an explicit world.");
		profileName = playerOperatorContext(host);
		if (profileName === undefined) throw new OperationError("configuration", "No AUTHOR context selected; pass --operator-profile or select one with sk config use-context.");
		notice = `Using AUTHOR context operator profile '${profileName}'.`;
	}
	let connection: { url: string; db: string }, authority: { operatorCredentialFile: string } | { operatorProfileName: string; resolveOperatorCredential: () => string };
	if (profileName !== undefined) {
		const operator = playerOperatorProfile(profileName, host, notice !== undefined);
		connection = { url: operator.url, db: operator.db };
		authority = { operatorProfileName: profileName, resolveOperatorCredential: operator.resolveOperatorCredential };
	} else {
		if (url === undefined || db === undefined || operator_credential_file === undefined)
			throw new OperationError("configuration", "Pass --operator-profile, or all of --url, --db, and --operator-credential-file.");
		connection = { url, db };
		authority = { operatorCredentialFile: resolve(host.cwd, operator_credential_file) };
	}
	const params = { ...player, ...connection };
	const paths = playerProfileDestinations(params, host.env, host.cwd);
	if (playerProfileCollision(paths, host)) return { kind: "outcome", name: createPlayerProfile.name, ...(notice === undefined ? {} : { notice }),
		outcome: { kind: "rejected", code: "destination_exists", message: "Profile or credential destination already exists." } };
	return { kind: "invocation", params: { ...params, profile_file: paths.profile, credential_file: paths.credential }, ...(notice === undefined ? {} : { notice }), verb: operationVerb(createPlayerProfile, {
		renderError: profileErrorRenderer(createPlayerProfile.name),
		async acquire(params, _context, signal) {
			const provision = await guardedProvisioning(open, { url: params.url, db: params.db, ...authority, signal });
			return { close: () => provision.close(), world: { kind: "per-call", connection: { url: params.url, db: params.db, profile: undefined }, client: provision.client } };
		},
	}) };
}
