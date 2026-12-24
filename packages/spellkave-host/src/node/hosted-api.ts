import { randomBytes } from "node:crypto";
import { closeSync, fstatSync, fsyncSync, lstatSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { Type, type TSchema } from "typebox";
import { defineOperation, OperationError, type OperationHost } from "@spellkave/tool-contracts/operation";
import { resolveApiAccess } from "@spellkave/world-client/oidc";
import type { WorldManagementServices } from "../world-operations.ts";

const production = "https://api.spellkave.com", testing = "https://api-test.spellkave.com";

const hostedOrigins = new Set([production, testing]);
const invalid = (message: string) => new OperationError("configuration", message);
function origin(value: string) {
	try {
		const url = new URL(value);
		if (url.protocol === "https:" && (value === url.origin || value === url.origin + "/")) return url.origin;
	} catch { /* fixed diagnostic below */ }
	throw invalid("--api-url must be an HTTPS origin.");
}

// Keep acquisition separate from dispatch. Never try a world bearer against the API.
async function apiCredential(services: WorldManagementServices, requested: string | undefined, allowCustom: boolean, signal: AbortSignal) {
	const login = services.login();
	const file = login?.identity.credential;
	if (!login || file?.kind !== "file") throw invalid("Sign in first with sk login.");
	const base = origin(requested ?? login.login.api_url ?? production);
	if (!hostedOrigins.has(base)) {
		if (login.login.grant_type === "client_credentials") throw invalid("Machines can use only the hosted production and test API origins.");
		if (!allowCustom) throw invalid("For a trusted custom HTTPS origin, explicitly pass --allow-custom-api.");
	}
	try {
		const bearer = await resolveApiAccess(file.path, { ...login.login, resource: login.url }, base, signal);
		return { base, bearer };
	} catch { throw invalid("Cannot obtain an API credential. Check the API URL and sign in again with sk login."); }
}

const field = Type.String({ minLength: 1 });
const name = Type.String({ pattern: "^(kavemouth-[1-9][0-9]*|dev-[a-z][a-z0-9]{1,15}-[1-9][0-9]?)$(?![\\s\\S])" });
const owner = Type.String({ pattern: "^user_[A-Za-z0-9]+$" });
const confirm = Type.String({ pattern: "^[0-9a-f]{64}$" });
const application = Type.String({ pattern: "^[A-Za-z0-9_-]{1,100}$" });
const world = { name, confirm };
const createFields = { name: Type.Optional(name), owner, server_version: Type.String({ pattern: "^v[0-9]+\\.[0-9]+\\.[0-9]+$" }) };
const requestIdPattern = "^[a-f0-9]{32}$";
const secret_file = Type.String({ minLength: 1, pattern: "^(?!-$)" });
type Args = Record<string, string>;
type Route = { method: string; fields: Record<string, TSchema>; positionals: string[]; path: (p: Args) => string };
const worlds = () => "/worlds";
const machines = () => "/machines";
const one = (p: Args) => "/worlds/" + p.name;
const app = (p: Args) => "/machines/" + p.application;
// The journal pages by row id, newest first.
const before = Type.Optional(Type.String({ pattern: "^[1-9][0-9]{0,14}$" }));
const older = (p: Args) => p.before ? "?before=" + p.before : "";
const route = (method: string, fields: Route["fields"], path: Route["path"], ...positionals: string[]): Route =>
	({ method, fields, path, positionals });
/** Route metadata and argument shapes shared by hosted commands. */
export const hostedRoutes: Record<string, Route> = {
	"world-list": route("GET", {}, worlds),
	"world-show": route("GET", { name }, one, "name"),
	"world-create": route("POST", createFields, worlds, "name"),
	"world-owner-set": route("PUT", { name, confirm: Type.Optional(confirm), owner: Type.Union([owner, Type.Literal("none")]) }, p => one(p) + "/owner", "name"),
	"world-readers-set": route("PUT", { ...world, file: field }, p => one(p) + "/readers", "name"),
	"world-withdraw": route("POST", world, p => one(p) + "/withdraw", "name"),
	"world-restore": route("POST", world, p => one(p) + "/restore", "name"),
	"world-delete": route("DELETE", world, one, "name"),
	"machine-list": route("GET", {}, machines),
	"machine-create": route("POST", { name: Type.String({ pattern: "^[A-Za-z0-9][A-Za-z0-9 _.-]{0,99}$" }), secret_file }, machines, "name"),
	"machine-secret-add": route("POST", { application, secret_file }, p => app(p) + "/secrets", "application"),
	"machine-secret-retire": route("DELETE", { application, secret_id: application, confirm: application }, p => app(p) + "/secrets/" + p.secret_id, "application", "secret_id"),
	"machine-remove": route("DELETE", { application, confirm: application }, app, "application"),
	"audit-list": route("GET", { before, show_addresses: Type.Optional(Type.Boolean()) }, p => "/audit" + older(p)),
	"audit-notices": route("GET", { before }, p => "/audit/notifications" + older(p)),
};

function payload(command: string, p: Args, host: OperationHost) {
	switch (command) {
		case "world-create": return { name: p.name, owner: p.owner, server_version: p.server_version };
		case "world-owner-set":
			if (p.owner === "none" && !p.confirm) throw invalid("Clearing ownership requires --confirm <identity>.");
			return { owner: p.owner === "none" ? null : p.owner, ...(p.confirm ? { identity: p.confirm } : {}) };
		case "machine-secret-retire":
			if (p.confirm !== p.secret_id) throw invalid("--confirm must match the secret ID.");
			return {};
		case "machine-remove":
			if (p.confirm !== p.application) throw invalid("--confirm must match the application.");
			return {};
		case "world-readers-set": {
			try {
				const readers = JSON.parse(host.readFile(p.file!) ?? "");
				if (Array.isArray(readers) && JSON.stringify(readers).length <= 8192) return { identity: p.confirm, readers };
			} catch { /* do not print file contents */ }
			throw invalid("Expected a readers JSON array of at most 8192 characters.");
		}
		case "machine-create": return { name: p.name };
		default: return p.confirm ? { identity: p.confirm } : {};
	}
}

// Reserve before issuing a one-time credential. Keep the same descriptor through delivery.
function reserve(path: string) {
	let fd: number;
	try { fd = openSync(path, "wx", 0o600); }
	catch { throw new OperationError("filesystem", "Choose a new, writable --secret-file."); }
	let saved = false;
	return {
		save(secret: unknown) {
			if (typeof secret !== "string" || !secret || /[\r\n\0]/.test(secret))
				throw new OperationError("connection", "No new secret delivered. Replays return metadata only. Check machine list before adding a new secret.");
			try { writeFileSync(fd, secret); fsyncSync(fd); saved = true; }
			catch { throw new OperationError("filesystem", "Secret delivery failed. Check machine list and rotate the issued secret."); }
		},
		close() {
			try {
				if (!saved) {
					const file = fstatSync(fd), current = lstatSync(path);
					if (file.dev === current.dev && file.ino === current.ino) unlinkSync(path);
				}
			} catch { /* path changed or removed */ }
			finally { closeSync(fd); }
		},
	};
}

const codes = new Set("invalid_request unauthorized developer_required forbidden https_required protected not_found ambiguous busy identity_mismatch lifecycle_refused name_exists retired unavailable quota rate_limit machine_refused conflict request_conflict".split(" "));
const worldFields = ["names", "name", "identity", "owner", "ownerStatus", "incomplete", "uncertain", "createdBy", "intendedOwner", "server_version", "withdrawnAt", "restored", "deleted", "updated", "before", "after"];
const machineFields = ["applicationId", "clientId", "name", "organizationId", "identity", "secretIds", "secretId", "retiredSecretId", "removed"];
// A journal entry also holds the caller's client address. It is personal data and is copied only on request.
const auditFields = ["id", "at", "subject", "role", "method", "route", "target", "status", "createReason", "lifecycleReason", "protected",
	"database", "identity", "owner", "moduleHash", "serverVersion", "applicationId", "secretId", "requestId", "replay"];
const noticeFields = ["id", "at", "action", "database", "identity", "actor", "recipient", "subject", "state", "attempts", "reason", "settled"];
// The API answered, but not in a shape this client knows. A failed request is a different case.
class UnexpectedReply extends Error {}
function pick(row: unknown, fields: string[]) {
	if (!row || typeof row !== "object") throw new UnexpectedReply();
	const result: Record<string, unknown> = {};
	for (const [k,v] of Object.entries(row)) {
		if (!fields.includes(k)) continue;
		if (v === null || ["string", "boolean", "number"].includes(typeof v) ||
			(["names", "secretIds"].includes(k) && Array.isArray(v) && v.every(item => typeof item === "string"))) result[k] = v;
	}
	if (!Object.keys(result).length) throw new UnexpectedReply();
	return result;
}
function receipt(command: string, data: Record<string, unknown>, addresses: boolean) {
	if (command.startsWith("audit-")) {
		const notices = command === "audit-notices";
		const rows = data[notices ? "notifications" : "entries"];
		if (!Array.isArray(rows)) throw new UnexpectedReply();
		if (notices) {
			if (typeof data.delivery !== "string" || !/^[a-z_]{1,40}$/.test(data.delivery)) throw new UnexpectedReply();
			return { delivery: data.delivery, notifications: rows.map(row => pick(row, noticeFields)) };
		}
		if (typeof data.anonymousRefusals !== "number") throw new UnexpectedReply();
		return { anonymousRefusals: data.anonymousRefusals, addresses: addresses ? "shown" : "hidden",
			entries: rows.map(row => pick(row, addresses ? [...auditFields, "address"] : auditFields)) };
	}
	const machine = command.startsWith("machine-");
	const key = machine ? "machines" : "worlds";
	const fields = machine ? machineFields : worldFields;
	if (!command.endsWith("-list")) return pick(data, fields);
	const rows = data[key];
	if (!Array.isArray(rows)) throw new UnexpectedReply();
	return { [key]: rows.map(row => pick(row, fields)) };
}

/** Build one hosted API operation using the selected profile. */
export function hostedOperation(command: string, services: WorldManagementServices) {
	return operation(command, services, "--request-id");
}

// `retryWith` is how the caller names the request ID: a CLI flag or a tool field.
function operation(command: string, services: WorldManagementServices, retryWith: string) {
	const spec = hostedRoutes[command]!;
	const write = spec.method !== "GET";
	const parameters = Type.Object({ ...spec.fields, api_url: Type.Optional(field), allow_custom_api: Type.Optional(Type.Boolean()),
		...(write ? { request_id: Type.Optional(Type.String({ pattern: requestIdPattern })) } : {}) }, { additionalProperties: false });
	return defineOperation<typeof parameters, Record<string, unknown>, "none", unknown, string>({
		name: command, rejections: [...codes, "http_error"], description: "Manage hosted worlds and machines.", world: "none", parameters,
		async run(params, { host, signal }) {
			const { allow_custom_api, show_addresses, ...values } = params as typeof params & { show_addresses?: boolean };
			const p = values as Args;
			const requestId = write ? p.request_id ?? randomBytes(16).toString("hex") : undefined;
			const body = write ? JSON.stringify({ requestId, ...payload(command, p, host) }) : undefined;
			const { base, bearer } = await apiCredential(services, p.api_url, allow_custom_api === true, signal);
			const output = p.secret_file ? reserve(p.secret_file) : undefined;
			const hint = requestId ? ` Retry the same write with ${retryWith} ${requestId}.` : "";
			try {
				// Recheck before each confirmed PUT, including retries after throttling.
				const checkOwner = command === "world-owner-set" && !!p.confirm;
				let checking = checkOwner;
				for (let attempt = 0; ; ) {
					const response = await fetch(base + "/v1" + (checking ? one(p) : spec.path(p)), {
						method: checking ? "GET" : spec.method, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
						headers: { Authorization: "Bearer " + bearer, ...(write && !checking ? { "Content-Type": "application/json" } : {}) },
						...(body && !checking ? { body } : {}),
					});
					const data = await response.json().catch(() => null) as Record<string, unknown> | null;
					if (response.status === 429 && attempt < 2) {
						const seconds = Number(response.headers.get("retry-after"));
						await sleep(Math.max(10 * 2 ** attempt, Math.min(60, seconds || 0)) * 1000, undefined, { signal });
						attempt++;
						checking = checkOwner;
						continue;
					}
					if (!response.ok) {
						const code = typeof data?.error === "string" && codes.has(data.error) ? data.error : "http_error";
						const reason = response.status === 401 ? " Sign in again with sk login." : response.status === 403 ? " Not allowed." : "";
						const retry = response.status === 429 || response.status === 503 ? hint : "";
						return { kind: "rejected", code, message: `HTTP ${response.status} ${code}.${reason}${retry}`,
							...(requestId ? { requestId } : {}) };
					}
					if (!data) throw new UnexpectedReply();
					if (checking) {
						if (data.identity !== p.confirm) throw invalid("World identity differs from --confirm. No owner change sent.");
						checking = false;
						continue;
					}
					const result = receipt(command, data, show_addresses === true);
					const publicText = JSON.stringify(result);
					if (publicText.includes(bearer) || (typeof data.secret === "string" && data.secret && publicText.includes(data.secret)))
						throw new Error();
					output?.save(data.secret);
					return { kind: "ok", value: { ...result, ...(requestId ? { requestId } : {}) } };
				}
			} catch (error) {
				const failure = error instanceof OperationError
					? new OperationError(error.reason, error.message + (requestId ? " Request ID " + requestId + "." : ""))
					: new OperationError(signal.aborted ? "aborted" : "connection", (signal.aborted ? "Cancelled." : error instanceof UnexpectedReply ? "Unexpected API reply." : "Cannot confirm API result.") + hint);
				throw requestId ? Object.assign(failure, { requestId }) : failure;
			} finally { output?.close(); }
		},
	});
}

/**
 * Only these operations may be offered by a dedicated local management MCP host.
 * The create request goes to the hosted World API. A model cannot opt into a custom origin,
 * must name the environment, and must pass a request ID or a name so that a repeated call
 * cannot create a second world.
 */
export function managementOperations(services: WorldManagementServices) {
	const hosted = operation("world-create", services, "request_id");
	return {
		create: defineOperation({
			name: hosted.name, world: "none", rejections: hosted.rejections,
			description: "Create one hosted developer world through the World API with the current sk login. api_url names the environment; there is no default. Pass request_id or name. When a reply is lost, repeat the call with the same request_id and unchanged other fields. A developer may name only their own user ID as owner.",
			parameters: Type.Object({
				...createFields,
				api_url: Type.Union([Type.Literal(testing), Type.Literal(production)],
					{ description: "The World API to create in: the test API or the production API. Required; there is no default." }),
				request_id: Type.Optional(Type.String({ pattern: requestIdPattern,
					description: "32 lower-case hex characters chosen by the caller. The same value with unchanged other fields replays the same create and never makes a second world. The same value with changed fields is refused with 409." })),
			}, { additionalProperties: false }),
			async run(params, context) {
				// Without a name the API derives one from the request ID, so a fresh ID would be a second world.
				if (!params.request_id && !params.name)
					return { kind: "rejected" as const, code: "invalid_request", message: "Pass request_id or name, so that a repeated call cannot create a second world." };
				// The hosted schema is built per route, so its static type is wider than this exact one.
				return hosted.run(params as Parameters<typeof hosted.run>[0], context);
			},
		}),
	};
}
