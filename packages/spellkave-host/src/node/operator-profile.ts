import { homedir } from "node:os";
import { resolve } from "node:path";
import { checkedProfileFile, loadProfileFromDisk, readCurrentContext, resolveCredential, resolveSpacetimeLoginToken } from "@spellkave/world-client";
import { currentWorktreeRoot, resolveCliPaths } from "@spellkave/world-client/node";
import { OperationError, type OperationHost } from "@spellkave/tool-contracts/operation";

function profileReader(host: OperationHost) {
	return (path: string) => {
		const text = host.readFile(resolve(host.cwd, path));
		if (text === null) throw Object.assign(new Error("File unavailable."), { code: "ENOENT" });
		return text;
	};
}

/** Read the selected author context for this host's worktree, without last-used or environment fallback. */
export function playerOperatorContext(host: OperationHost): string | undefined {
	const worktree = currentWorktreeRoot(host.cwd);
	return worktree === undefined ? undefined : readCurrentContext(resolveCliPaths({ env: host.env }), { readFileSync: profileReader(host) }, worktree);
}

/** Resolve a provisioning target and a private credential reader from an existing operator profile. */
export function playerOperatorProfile(name: string, host: OperationHost, requireAuthor = false) {
	const readFile = profileReader(host);
	let profile: ReturnType<typeof loadProfileFromDisk>;
	try { profile = loadProfileFromDisk(checkedProfileFile(resolveCliPaths({ env: host.env }), name), { readFileSync: readFile }); }
	catch { throw new OperationError("configuration", "Cannot load the operator profile."); }
	if (requireAuthor && profile.identity.role !== "author")
		throw new OperationError("configuration", "Selected context must be an AUTHOR profile; pass --operator-profile to choose another.");
	return { url: profile.connection.url, db: profile.connection.db, resolveOperatorCredential: () => {
		try {
			const options = { env: host.env, readFile, home: host.env.HOME ?? homedir() };
			return profile.identity.credential === undefined
				? resolveSpacetimeLoginToken(options)
				: resolveCredential(profile.identity.credential, options);
		} catch { throw new OperationError("configuration", "Cannot resolve the operator profile credential."); }
	} };
}
