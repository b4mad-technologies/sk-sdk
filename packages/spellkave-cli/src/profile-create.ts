import { resolve } from "node:path";
import { Type } from "typebox";
import { Check } from "typebox/value";
import { createNodeOperationHost, operationVerb, runOperationCli, type SkContext } from "@spellkave/cli-plugin";
import { OperationError, type Operation, type OperationWorld } from "@spellkave/tool-contracts/operation";
import type { Static, TSchema } from "typebox";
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

/** Step-d extraction point: core owns open/close; operationVerb remains file-only. */
async function runConnectedOperation<P extends TSchema, V, Client, Code extends string>(
	operation: Operation<P, V, "per-call", Client, Code>, params: Static<P>, ctx: SkContext,
	open: (signal: AbortSignal) => Promise<{ world: OperationWorld<"per-call", Client>; close(): void }>,
) {
	const abort = new AbortController();
	const interrupt = () => abort.abort();
	process.once("SIGINT", interrupt);
	let opened: Awaited<ReturnType<typeof open>> | undefined;
	try {
		opened = await open(abort.signal);
		return await operation.run(params, { host: createNodeOperationHost(ctx.host.env, ctx.host.cwd), config: ctx.config, signal: abort.signal, world: opened.world });
	} finally {
		process.removeListener("SIGINT", interrupt);
		opened?.close();
	}
}

export async function runProfileCreate(
	verb: "create-player" | "create-author", argv: string[], ctx: SkContext,
	open: (options: PlayerProvisioningOptions) => Promise<PlayerProvisioning> = openPlayerProvisioning,
): Promise<number> {
	if (verb === "create-author") {
		const schema = Type.Omit(createAuthorProfile.parameters, ["profile_file"]);
		let prepared: Static<typeof createAuthorProfile.parameters>;
		try {
			const args = parseToolArgs(deriveFlags(schema), argv, ["name"]) as Static<typeof schema>;
			if (!Check(schema, args)) throw new OperationError("configuration", "Invalid create-author arguments; see sk help config.");
			const paths = authorProfileDestinations(args, ctx.host.env, ctx.host.cwd);
			prepared = { ...args, profile_file: paths.profile, credential_file: paths.credential };
		} catch (error) { return runOperationCli(createAuthorProfile, ctx, async () => { throw error; }); }
		return operationVerb(createAuthorProfile).run(prepared, ctx);
	}

	return runOperationCli(createPlayerProfile, ctx, async () => {
		const args = parseToolArgs(deriveFlags(playerParameters), argv, ["name"]) as Static<typeof playerParameters>;
		// Schema validation must also precede opening a connection.
		if (!Check(playerParameters, args)) throw new OperationError("configuration", "Invalid create-player arguments; see sk help config.");
		const { operator_credential_file, ...params } = args;
		const paths = playerProfileDestinations(params, ctx.host.env, ctx.host.cwd);
		if (playerProfileCollision(paths, ctx.host)) return { kind: "rejected", code: "destination_exists", message: "Profile or credential destination already exists." };
		return runConnectedOperation(createPlayerProfile, { ...params, profile_file: paths.profile, credential_file: paths.credential }, ctx, async (signal) => {
			const provision = await open({ url: params.url, db: params.db, operatorCredentialFile: resolve(ctx.host.cwd, operator_credential_file), signal });
			return { close: () => provision.close(), world: { kind: "per-call", connection: { url: params.url, db: params.db, profile: undefined }, client: provision.client } };
		});
	});
}
