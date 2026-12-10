/** Node-only profile composition using the same profile/credential ports as sk. */
import { existsSync } from "node:fs";
import { checkedProfileFile, type PersonaProfile } from "@spellkave/world-client";
import {
	loadProfileFromDisk, readCurrentContext, readLastUsedProfile, resolveCliPaths,
	resolveConnection, resolveCredential, resolveSpacetimeLoginToken,
	resolveSpacetimeClientCredentialToken, resolveSpacetimeConfigPathToken,
} from "@spellkave/world-client/node";

export type PiRole = "PLAYER" | "AUTHOR";
export class SeatUnavailable extends Error {
	constructor() { super("No player seat exists. Ask the owner to provision the selected sk player profile and body, then send another message; tools will be retried without restarting pi."); }
}
export interface PiProfile {
	url: string;
	db: string;
	actorId?: string;
	token: string;
}

/** Host-only result: never pass this object to Pi messages, tools or logs. */
export function resolvePiProfile(role: PiRole, name: string | undefined, env = process.env): PiProfile {
	const paths = resolveCliPaths({ env });
	let selected = name;
	let profile: PersonaProfile | undefined;
	let url = env.SPELLKAVE_URL ?? "";
	let db = env.SPELLKAVE_DB ?? "spellkave-dev";
	let actorId = env.SPELLKAVE_ACTOR;
	if (role === "AUTHOR") {
		// sk's AUTHOR ladder: explicit profile > environment > worktree context.
		selected ??= url ? undefined : readCurrentContext(paths);
	} else if (selected === undefined && !(url && actorId)) {
		// sk's PLAYER ladder: explicit profile > last-used > app default > env.
		selected = resolveConnection({}, {
			paths, built_in_url: url, built_in_db: db, last_used_profile: readLastUsedProfile(paths),
		}).profile;
	}
	if (selected !== undefined) {
		const file = checkedProfileFile(paths, selected);
		if (role === "PLAYER" && !existsSync(file)) throw new SeatUnavailable();
		profile = loadProfileFromDisk(file);
		({ url, db } = profile.connection);
		actorId = profile.identity.in_world_self;
	}
	if (role === "PLAYER" && (!url || !actorId || actorId === "0")) throw new SeatUnavailable();
	if (!url || !db.trim()) throw new Error("Select an sk profile or configure SPELLKAVE_URL and SPELLKAVE_DB.");
	const target = new URL(url);
	if (!["http:", "https:", "ws:", "wss:"].includes(target.protocol) || target.username || target.password || target.search || target.hash)
		throw new Error("Invalid world URL.");
	const token = profile
		? profile.identity.credential === undefined ? resolveSpacetimeLoginToken({ env }) : resolveCredential(profile.identity.credential, { env })
		: env.SPELLKAVE_CONNECT_TOKEN || resolveSpacetimeClientCredentialToken(url, db, { env, home: env.HOME }) || resolveSpacetimeConfigPathToken({ env });
	if (!token) throw new Error("An explicit sk credential is required.");
	return { url, db, actorId, token };
}

/** Fail before opening a connection, as well as inside the publisher adapter. */
export function assertLocalPublisherTarget(url: string): void {
	const target = new URL(url);
	if (target.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)
		|| target.username || target.password || target.pathname !== "/" || target.search || target.hash)
		throw new Error("Local publisher mode requires an uncredentialed loopback HTTP world URL.");
}
