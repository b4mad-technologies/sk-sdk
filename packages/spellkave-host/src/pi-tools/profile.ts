/** Node-only profile composition using the same profile/credential ports as sk. */
import { existsSync } from "node:fs";
import { checkedProfileFile, type PersonaProfile } from "@spellkave/world-client";
import {
	loadProfileFromDisk, readCurrentContext, readLastUsedProfile, resolveCliPaths,
	resolveConnection, resolveCredential, resolveCredentialAsync, resolveSpacetimeLoginToken,
	resolveSpacetimeClientCredentialToken, resolveSpacetimeConfigPathToken,
} from "@spellkave/world-client/node";

export type PiRole = "PLAYER" | "AUTHOR";
/** Safe categories only: never include raw profile, credential or transport errors. */
export class PiProfileError extends Error {
	constructor(name: string | undefined, reason: string) {
		super(`${name === undefined ? "The selected sk configuration" : `Profile ${JSON.stringify(name)}`}: ${reason}. Run sk config get-contexts to list profiles, then select or repair the intended profile and send another message.`);
	}
}
export class WorldOwnerRequired extends Error {
	constructor() {
		super("you do not own this world; ask the operator to assign you as owner");
		this.name = "WorldOwnerRequired";
	}
}
export class SeatUnavailable extends Error {
	constructor(name?: string, reason?: string) {
		super(`${name === undefined ? "" : `Profile ${JSON.stringify(name)}: ${reason ?? "no player body"}. `}No player seat exists. Ask the owner to provision the selected sk player profile and body, then send another message; tools will be retried without restarting pi. Run sk config get-contexts to list profiles.`);
	}
}
export interface PiProfile {
	profileName?: string;
	url: string;
	db: string;
	actorId?: string;
	token: string;
}

/** Host-only result: never pass this object to Pi messages, tools or logs. */
function preparePiProfile(role: PiRole, name: string | undefined, env = process.env) {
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
		let file: string;
		try { file = checkedProfileFile(paths, selected); }
		catch { throw new PiProfileError(selected, "invalid profile name"); }
		if (!existsSync(file)) {
			if (role === "PLAYER") throw new SeatUnavailable(selected, "not found");
			throw new PiProfileError(selected, "not found");
		}
		try { profile = loadProfileFromDisk(file); }
		catch { throw new PiProfileError(selected, "cannot read or parse profile"); }
		({ url, db } = profile.connection);
		actorId = profile.identity.in_world_self;
	}
	if (!url || !db.trim()) throw new PiProfileError(selected, "missing connection.url or connection.db");
	if (role === "PLAYER" && (!url || !actorId || actorId === "0")) throw new SeatUnavailable(selected);
	let target: URL;
	try { target = new URL(url); }
	catch { throw new PiProfileError(selected, "invalid world URL"); }
	if (!["http:", "https:", "ws:", "wss:"].includes(target.protocol) || target.username || target.password || target.search || target.hash)
		throw new PiProfileError(selected, "invalid world URL");
	return { selected, profile, env, url, db, actorId };
}
type PreparedPiProfile = ReturnType<typeof preparePiProfile>;
function piToken<T>(p: PreparedPiProfile, resolve: (ref: NonNullable<PersonaProfile["identity"]["credential"]>, opts: { env: NodeJS.ProcessEnv }) => T): T | string | undefined {
	return p.profile
		? p.profile.identity.credential === undefined ? resolveSpacetimeLoginToken({ env: p.env }) : resolve(p.profile.identity.credential, { env: p.env })
		: p.env.SPELLKAVE_CONNECT_TOKEN || resolveSpacetimeClientCredentialToken(p.url, p.db, { env: p.env, home: p.env.HOME }) || resolveSpacetimeConfigPathToken({ env: p.env });
}
function completedPiProfile(p: PreparedPiProfile, token: string | undefined): PiProfile {
	if (!token) throw new PiProfileError(p.selected, "no credentials available");
	return { ...(p.selected === undefined ? {} : { profileName: p.selected }), url: p.url, db: p.db, actorId: p.actorId, token };
}
/** Synchronous compatibility path; asynchronous hosts use resolvePiProfileAsync. */
export function resolvePiProfile(role: PiRole, name: string | undefined, env = process.env): PiProfile {
	const p = preparePiProfile(role, name, env);
	try { return completedPiProfile(p, piToken(p, resolveCredential)); }
	catch { throw new PiProfileError(p.selected, "no readable credentials"); }
}
/** Resolve the same profile with nonblocking refresh for Pi's async launch path. */
export async function resolvePiProfileAsync(role: PiRole, name: string | undefined, env = process.env): Promise<PiProfile> {
	const p = preparePiProfile(role, name, env);
	try { return completedPiProfile(p, await piToken(p, resolveCredentialAsync)); }
	catch { throw new PiProfileError(p.selected, "no readable credentials"); }
}

/** Fail before opening a connection, as well as inside the publisher adapter. */
export function assertLocalPublisherTarget(url: string): void {
	const target = new URL(url);
	if (target.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)
		|| target.username || target.password || target.pathname !== "/" || target.search || target.hash)
		throw new Error("Local publisher mode requires an uncredentialed loopback HTTP world URL.");
}
