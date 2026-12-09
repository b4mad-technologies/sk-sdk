import { Type } from "typebox";
import { serializePersonaProfile, validateProfileName } from "@spellkave/world-client";
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";

/** Local file creation only; a role label grants no world authority. */
export const createAuthorProfile = defineOperation({
	name: "create-author", description: "Create an author persona using an existing credential file", world: "none",
	parameters: Type.Object({ name: Type.String({ minLength: 1 }), url: Type.String({ minLength: 1 }), db: Type.String({ minLength: 1 }), credential_file: Type.String({ minLength: 1 }), profile_file: Type.String({ minLength: 1 }) }, { additionalProperties: false }),
	rejections: ["destination_exists"] as const,
	async run(params, ctx) {
		try { validateProfileName(params.name); } catch { throw new OperationError("configuration", "Invalid author profile name."); }
		const path = params.profile_file;
		const credential = params.credential_file;
		if (!ctx.host.exists(credential))
			throw new OperationError("configuration", "The explicit credential file does not exist.");
		if (ctx.host.exists(path)) return { kind: "rejected", code: "destination_exists", message: "Profile destination already exists." };
		ctx.host.writeFile(path, serializePersonaProfile({
			connection: { url: params.url, db: params.db },
			identity: { role: "author", in_world_self: "0", credential: { kind: "file", path: credential } }, defaults: {},
		}), { exclusive: true });
		return { kind: "ok", value: { name: params.name, profile: path, credential } };
	},
});
