// Persona-profile + app-config TOML model and loaders.
//
// Mirrors the Rust types in `client/src/config.rs` and `client/src/config_io.rs`:
//
//   AppConfig {
//     default_profile: Option<String>,
//   }
//
//   PersonaProfile {
//     connection: { url, db, env? }
//     identity:   { role, in_world_self, credential? }
//     defaults:   { mode? }
//   }
//
// The Rust code uses `serde(deny_unknown_fields)`. We mirror that here by
// rejecting any top-level / table keys that are not in the schema. OIDC login
// profiles add a public login table and may omit role, body and connection. This
// prevents host-private extensions to the profile shape from drifting away
// from the Rust contract. The one exception is app-config tables: that file is
// also the sk CLI's global config, whose layer owns its sections.

import { parse as parseToml, stringify as stringifyToml } from "smol-toml";

import type { CredentialRef } from "./credential";

/**
 * Application configuration containing an optional default persona-profile name.
 */
export interface AppConfig {
	default_profile?: string;
}

/**
 * Profile world URL and database with an optional environment label.
 */
export interface ConnectionConfig {
	url: string;
	db: string;
	env?: string;
}

/**
 * Persona role and in-world self reference with an optional credential source; these profile
 * values do not establish handshake authority.
 */
export interface IdentityConfig {
	role?: string;
	in_world_self?: string;
	credential?: CredentialRef;
}

/**
 * Optional per-profile interaction mode default.
 */
export interface PersonaDefaults {
	mode?: string;
}

/** Secret location only; inline client secrets are never supported. */
export type ClientSecretRef = { kind: "file"; path: string } | { kind: "env_var"; name: string };

/**
 * Parsed connection, identity and interaction defaults for one host persona profile.
 */
export interface PersonaProfile {
	connection: ConnectionConfig;
	identity: IdentityConfig;
	defaults: PersonaDefaults;
	/** Public OIDC client settings, without tokens. */
	login?: { issuer: string; client_id: string; audience: string; api_url?: string;
		grant_type?: "client_credentials"; client_secret?: ClientSecretRef;
		/** Optional OAuth resource request, independent of the expected token audience. */
		resource?: string;
	};
}

const APP_CONFIG_KEYS = new Set(["default_profile"]);
const PROFILE_TABLES = new Set(["connection", "identity", "defaults", "login"]);
const CONNECTION_KEYS = new Set(["url", "db", "env"]);
const IDENTITY_KEYS = new Set(["role", "in_world_self", "credential"]);
const DEFAULTS_KEYS = new Set(["mode"]);

/**
 * Parses application TOML and rejects unknown top-level values or a non-string default_profile.
 * An omitted default remains absent. Tables are skipped: the same file is the CLI's global config,
 * whose own layer owns and validates sections such as `[plugins]`, `[author]` and plugin keys.
 */
export function parseAppConfig(text: string): AppConfig {
	const raw = parseToml(text) as Record<string, unknown>;
	for (const [k, v] of Object.entries(raw)) {
		if (APP_CONFIG_KEYS.has(k) || isTable(v)) continue;
		throw new Error(`unknown field in config.toml: '${k}'`);
	}
	const out: AppConfig = {};
	if (raw.default_profile !== undefined) {
		if (typeof raw.default_profile !== "string") {
			throw new Error("config.toml default_profile must be a string");
		}
		out.default_profile = raw.default_profile;
	}
	return out;
}

function isTable(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

/**
 * Parses persona TOML, requiring connection and identity tables and rejecting unknown tables,
 * keys or malformed credential references. Separate contract validation is performed by
 * loadProfileFromDisk.
 */
export function parsePersonaProfile(text: string): PersonaProfile {
	const raw = parseToml(text) as Record<string, unknown>;
	for (const k of Object.keys(raw)) {
		if (!PROFILE_TABLES.has(k)) {
			throw new Error(`unknown table in profile: '${k}'`);
		}
	}
	let login: PersonaProfile["login"];
	if (raw.login !== undefined) {
		if (!isTable(raw.login)) throw new Error("profile [login] is not a table");
		checkOnlyKeys(raw.login, new Set(["issuer", "client_id", "audience", "api_url", "grant_type", "client_secret", "resource"]), "login");
		login = { issuer: requireString(raw.login, "login.issuer"), client_id: requireString(raw.login, "login.client_id"), audience: requireString(raw.login, "login.audience") };
		if (raw.login.grant_type !== undefined) {
			if (raw.login.grant_type !== "client_credentials") throw new Error("Unsupported login grant_type");
			login.grant_type = "client_credentials";
		}
		if (raw.login.client_secret !== undefined) {
			const ref = parseCredentialRef(raw.login.client_secret);
			if (!ref || ref.kind === "inline") throw new Error("Client secret requires a file or environment reference");
			login.client_secret = ref;
		}
		const api = optionalString(raw.login, "login.api_url");
		if (api !== undefined) login.api_url = api;
		const resource = optionalString(raw.login, "login.resource");
		if (resource !== undefined) login.resource = resource;
		if (!login.grant_type && (login.client_secret || login.resource !== undefined)) throw new Error("Client secret and resource require client_credentials");
	}
	const connection = raw.connection === undefined && login ? { url: "", db: "" } : parseConnectionTable(raw.connection);
	const identity = parseIdentityTable(raw.identity);
	const defaults = parseDefaultsTable(raw.defaults);
	return { connection, identity, defaults, ...(login ? { login } : {}) };
}

function parseConnectionTable(raw: unknown): ConnectionConfig {
	if (raw === undefined) {
		throw new Error("profile missing required [connection] table");
	}
	if (typeof raw !== "object" || raw === null) {
		throw new Error("profile [connection] is not a table");
	}
	const obj = raw as Record<string, unknown>;
	for (const k of Object.keys(obj)) {
		if (!CONNECTION_KEYS.has(k)) {
			throw new Error(`unknown field in [connection]: '${k}'`);
		}
	}
	const url = requireString(obj, "connection.url");
	const db = requireString(obj, "connection.db");
	const env = optionalString(obj, "connection.env");
	return env === undefined ? { url, db } : { url, db, env };
}

function parseIdentityTable(raw: unknown): IdentityConfig {
	if (raw === undefined) {
		throw new Error("profile missing required [identity] table");
	}
	if (typeof raw !== "object" || raw === null) {
		throw new Error("profile [identity] is not a table");
	}
	const obj = raw as Record<string, unknown>;
	for (const k of Object.keys(obj)) {
		if (!IDENTITY_KEYS.has(k)) {
			throw new Error(`unknown field in [identity]: '${k}'`);
		}
	}
	const role = optionalString(obj, "identity.role");
	const in_world_self = optionalString(obj, "identity.in_world_self");
	const credential = parseCredentialRef(obj.credential);
	return { ...(role === undefined ? {} : { role }), ...(in_world_self === undefined ? {} : { in_world_self }), ...(credential === undefined ? {} : { credential }) };
}

function parseDefaultsTable(raw: unknown): PersonaDefaults {
	if (raw === undefined) return {};
	if (typeof raw !== "object" || raw === null) {
		throw new Error("profile [defaults] is not a table");
	}
	const obj = raw as Record<string, unknown>;
	for (const k of Object.keys(obj)) {
		if (!DEFAULTS_KEYS.has(k)) {
			throw new Error(`unknown field in [defaults]: '${k}'`);
		}
	}
	const mode = optionalString(obj, "defaults.mode");
	return mode === undefined ? {} : { mode };
}

function parseCredentialRef(raw: unknown): CredentialRef | undefined {
	if (raw === undefined) return undefined;
	if (typeof raw !== "object" || raw === null) {
		throw new Error("identity.credential must be an inline table");
	}
	const obj = raw as Record<string, unknown>;
	const kind = obj.kind;
	if (typeof kind !== "string") {
		throw new Error("identity.credential.kind is required (env_var | file | inline)");
	}
	switch (kind) {
		case "env_var": {
			const name = requireString(obj, "identity.credential.name");
			const allowed = new Set(["kind", "name"]);
			checkOnlyKeys(obj, allowed, "identity.credential");
			return { kind: "env_var", name };
		}
		case "file": {
			const path = requireString(obj, "identity.credential.path");
			const allowed = new Set(["kind", "path"]);
			checkOnlyKeys(obj, allowed, "identity.credential");
			return { kind: "file", path };
		}
		case "inline": {
			const value = requireString(obj, "identity.credential.value");
			const allowed = new Set(["kind", "value"]);
			checkOnlyKeys(obj, allowed, "identity.credential");
			return { kind: "inline", value };
		}
		default:
			throw new Error(`identity.credential.kind '${kind}' is not one of env_var | file | inline`);
	}
}

function requireString(obj: Record<string, unknown>, label: string): string {
	const v = obj[label.split(".").pop() ?? label];
	if (typeof v !== "string") {
		throw new Error(`${label} is required and must be a string`);
	}
	return v;
}

function optionalString(obj: Record<string, unknown>, label: string): string | undefined {
	const key = label.split(".").pop() ?? label;
	const v = obj[key];
	if (v === undefined) return undefined;
	if (typeof v !== "string") {
		throw new Error(`${label} must be a string when present`);
	}
	return v;
}

function checkOnlyKeys(obj: Record<string, unknown>, allowed: Set<string>, label: string): void {
	for (const k of Object.keys(obj)) {
		if (!allowed.has(k)) {
			throw new Error(`unknown field in ${label}: '${k}'`);
		}
	}
}

/**
 * Cross-field validity for a parsed profile. Legacy personas retain required
 * connection/identity fields; OIDC login profiles may be identity-only.
 */
export function validatePersonaContract(profile: PersonaProfile): void {
	const c = profile.connection;
	if (!profile.login && c.url.trim().length === 0) {
		throw new Error("profile connection.url must not be empty");
	}
	if (!profile.login && c.db.trim().length === 0) {
		throw new Error("profile connection.db must not be empty");
	}
	const id = profile.identity;
	if ((!profile.login || id.role !== undefined) && !id.role?.trim()) {
		throw new Error("profile identity.role must not be empty");
	}
	if ((!profile.login || id.in_world_self !== undefined) && !id.in_world_self?.trim()) {
		throw new Error("profile identity.in_world_self must not be empty");
	}
}

/**
 * Render a profile as TOML that `parsePersonaProfile` reads back unchanged.
 * `header` lines are written as leading `#` comments.
 */
export function serializePersonaProfile(
	profile: PersonaProfile,
	header: readonly string[] = [],
): string {
	const body: Record<string, unknown> = {
		connection: { ...profile.connection },
		identity: { ...profile.identity },
	};
	if (profile.login) {
		body.login = { ...profile.login };
		if (!profile.connection.url && !profile.connection.db) delete body.connection;
	}
	if (Object.keys(profile.defaults).length > 0) body.defaults = { ...profile.defaults };
	const comments = header.map((line) => `# ${line}`.trimEnd()).join("\n");
	return `${comments.length > 0 ? `${comments}\n` : ""}${stringifyToml(body)}\n`;
}

/**
 * Injected UTF-8 file reader required by the core profile loaders. Node-bound defaults are
 * available through the SDK’s node entry point.
 */
export interface ProfileIo {
	readFileSync?: (path: string) => string;
}

/**
 * Reads and parses application configuration using the injected reader. A missing file returns
 * an empty config; other read and parse failures propagate.
 */
export function loadAppConfigFromDisk(path: string, io: ProfileIo = {}): AppConfig {
	const text = read(path, io);
	if (text === undefined) return {};
	return parseAppConfig(text);
}

/**
 * Reads, parses and validates a persona profile through the injected reader. A missing profile
 * file is an error.
 */
export function loadProfileFromDisk(path: string, io: ProfileIo = {}): PersonaProfile {
	const text = read(path, io);
	if (text === undefined) {
		throw new Error(`profile file not found: ${path}`);
	}
	const profile = parsePersonaProfile(text);
	validatePersonaContract(profile);
	return profile;
}

function read(path: string, io: ProfileIo): string | undefined {
	const reader = io.readFileSync;
	if (reader === undefined) {
		throw new Error(
			"profile loaders require io.readFileSync; use @spellkave/world-client/node for the Node-bound default",
		);
	}
	try {
		return reader(path);
	} catch (err: unknown) {
		if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return undefined;
		throw err;
	}
}
