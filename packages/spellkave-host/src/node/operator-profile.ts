import { homedir } from "node:os";
import { resolve } from "node:path";
import { checkedProfileFile, loadProfileFromDisk, readCurrentContext, resolveSpacetimeLoginToken, type CredentialRef } from "@spellkave/world-client";
import { currentWorktreeRoot, resolveCliPaths, resolveCredential } from "@spellkave/world-client/node";
import { OperationError, type OperationHost } from "@spellkave/tool-contracts/operation";

/** A source-category diagnostic constructed without credential values or raw reader errors. */
export class OperatorProfileCredentialError extends OperationError {
	constructor(name: string, credential: CredentialRef | undefined) {
		const reason = credential === undefined ? "login lookup failed"
			: credential.kind === "env_var" ? `env_var ${JSON.stringify(credential.name)} not set or empty`
			: credential.kind === "file" ? "credential file unreadable or empty"
			: "inline credential empty";
		super("configuration", `Cannot resolve the credential of operator profile '${name}': ${reason}.`);
	}
}

function profileReader(host: OperationHost) {
	return (path: string) => {
		const text = host.readFile(resolve(host.cwd, path));
		if (text === null) throw Object.assign(new Error("File unavailable."), { code: host.exists(resolve(host.cwd, path)) ? "EACCES" : "ENOENT" });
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
	let path: string;
	try { path = checkedProfileFile(resolveCliPaths({ env: host.env }), name); }
	catch { throw new OperationError("configuration", `Cannot load operator profile ${JSON.stringify(name)}: invalid profile name or storage root.`); }
	let profile: ReturnType<typeof loadProfileFromDisk>, readFailure: "missing" | "unreadable" | undefined;
	try { profile = loadProfileFromDisk(path, { readFileSync(path) {
		try { return readFile(path); }
		catch (error) {
			readFailure = (error as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing" : "unreadable";
			throw error;
		}
	} }); }
	catch {
		const reason = readFailure === "missing" ? `profile not found at ${JSON.stringify(path)}`
			: readFailure === "unreadable" ? "profile file unreadable" : "invalid profile file";
		throw new OperationError("configuration", `Cannot load operator profile '${name}': ${reason}.`);
	}
	if (!profile.connection.url || !profile.connection.db) throw new OperationError("configuration", "Profile needs connection.url and connection.db before using a world.");
	if (requireAuthor && profile.identity.role !== "author")
		throw new OperationError("configuration", "Selected context must be an AUTHOR profile; pass --operator-profile to choose another.");
	return { url: profile.connection.url, db: profile.connection.db, resolveOperatorCredential: () => {
		try {
			const options = { env: host.env, readFile, home: host.env.HOME ?? homedir() };
			return profile.identity.credential === undefined
				? resolveSpacetimeLoginToken(options)
				: resolveCredential(profile.identity.credential, options);
		} catch { throw new OperatorProfileCredentialError(name, profile.identity.credential); }
	} };
}
