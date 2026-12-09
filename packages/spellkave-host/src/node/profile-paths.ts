import { resolve } from "node:path";
import { checkedProfileFile, checkedPersonaStateDir } from "@spellkave/world-client";
import { resolveCliPaths } from "@spellkave/world-client/node";
import { OperationError } from "@spellkave/tool-contracts/operation";

/** Host preflight: resolve explicit paths without inspecting git or a node layout. */
export function playerProfileDestinations(params: { name: string; url: string; db: string; body: string; credential_file?: string }, env: NodeJS.ProcessEnv, cwd: string) {
	let credential: string;
	try { credential = params.credential_file ?? `${checkedPersonaStateDir(resolveCliPaths({ env }), params.name)}/credential.token`; }
	catch { throw new OperationError("configuration", "Invalid profile name or storage root."); }
	const paths = authorProfileDestinations({ ...params, credential_file: credential }, env, cwd);
	if (!/^[a-z0-9_]+\/[A-Za-z0-9_./-]+$/.test(params.body) || paths.profile === paths.credential)
		throw new OperationError("configuration", "Invalid body key or credential destination.");
	return paths;
}

/** Validate the profile target and resolve its profile and input-credential paths. */
export function authorProfileDestinations(params: { name: string; url: string; db: string; credential_file: string }, env: NodeJS.ProcessEnv, cwd: string) {
	try {
		const url = new URL(params.url);
		if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || !params.db.trim()) throw new Error();
		return { profile: resolve(cwd, checkedProfileFile(resolveCliPaths({ env }), params.name)), credential: resolve(cwd, params.credential_file) };
	} catch { throw new OperationError("configuration", "Invalid profile name, world address, or credential destination."); }
}
