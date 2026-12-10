import { resolve } from "node:path";
import { Type } from "typebox";
import { Check } from "typebox/value";
import { runOperationCli, projectOperationCli, type SkContext } from "@spellkave/cli-plugin";
import { OperationError } from "@spellkave/tool-contracts/operation";
import type { Static } from "typebox";
import {
	createAuthorProfile, createPlayerProfile, openPlayerProvisioning, playerProfileCollision,
	playerProfileDestinations, authorProfileDestinations, playerProfileParameters, type PlayerProvisioningOptions, type PlayerProvisioning,
} from "@spellkave/host/node";
import { deriveFlags, parseToolArgs } from "./args.ts";

const playerParameters = Type.Object({ ...Type.Omit(playerProfileParameters, ["profile_file", "credential_file"]).properties,
	credential_file: Type.Optional(Type.String({ minLength: 1 })),
	operator_credential_file: Type.String({ minLength: 1 }),
}, { additionalProperties: false });

export const PROFILE_CREATE_HELP = [
	"sk config create-player <name> --url <url> --db <db> --body <bundle/key> --operator-credential-file <path> [--credential-file <path>]",
	"sk config create-author <name> --url <url> --db <db> --credential-file <path>",
	"Creates a persona profile without selecting a context. Existing destinations are refused.",
].join("\n");

export async function runProfileCreate(
	verb: "create-player" | "create-author", argv: string[], ctx: SkContext,
	open: (options: PlayerProvisioningOptions) => Promise<PlayerProvisioning> = openPlayerProvisioning,
): Promise<number> {
	try {
		if (verb === "create-author") {
			const schema = Type.Omit(createAuthorProfile.parameters, ["profile_file"]);
			const args = parseToolArgs(deriveFlags(schema), argv, ["name"]) as Static<typeof schema>;
			if (!Check(schema, args)) throw new OperationError("configuration", "Invalid create-author arguments; see sk help config.");
			const paths = authorProfileDestinations(args, ctx.host.env, ctx.host.cwd);
			return runOperationCli(createAuthorProfile, { ...args, profile_file: paths.profile, credential_file: paths.credential }, ctx);
		}
		const args = parseToolArgs(deriveFlags(playerParameters), argv, ["name"]) as Static<typeof playerParameters>;
		if (!Check(playerParameters, args)) throw new OperationError("configuration", "Invalid create-player arguments; see sk help config.");
		const { operator_credential_file, ...params } = args;
		const paths = playerProfileDestinations(params, ctx.host.env, ctx.host.cwd);
		if (playerProfileCollision(paths, ctx.host)) return projectOperationCli(createPlayerProfile, ctx,
			Promise.resolve({ kind: "rejected", code: "destination_exists", message: "Profile or credential destination already exists." }));
		return runOperationCli(createPlayerProfile, { ...params, profile_file: paths.profile, credential_file: paths.credential }, ctx, {
			async acquire(params, ctx, signal) {
				const provision = await open({ url: params.url, db: params.db, operatorCredentialFile: resolve(ctx.host.cwd, operator_credential_file), signal });
				return { close: () => provision.close(), world: { kind: "per-call", connection: { url: params.url, db: params.db, profile: undefined }, client: provision.client } };
			},
		});
	} catch (error) {
		return projectOperationCli({ name: verb }, ctx, Promise.reject(error));
	}
}
