import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";
import { checkedProfileFile, serializePersonaProfile, WorldResetTransactionError, type PersonaProfile } from "@spellkave/world-client";
import { resolveCliPaths } from "@spellkave/world-client/node";
import { writeOidcCredential } from "@spellkave/world-client/oidc";
import { createNodeWorldServices, worldResetFailure } from "../world-management.ts";
import { createWorldOperations } from "../../world-operations.ts";
import type { openWorldBinding, WorldBinding } from "../../world-binding.ts";

const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach(root => rmSync(root, { force: true, recursive: true })); vi.restoreAllMocks(); });
function fixture(options: { admin?: boolean; publisher?: boolean; error?: Error; increment?: bigint; delayed?: boolean } = {}) {
	const root = mkdtempSync(join(tmpdir(), "world-management-")); roots.push(root);
	const host = createNodeOperationHost({ SPELLKAVE_HOME: root, HOME: root }, root), paths = resolveCliPaths({ env: host.env });
	const credential = join(root, "private.token"); host.writeFile(credential, "private-static-bearer", { mode: 0o600 });
	const profile: PersonaProfile = { connection: { url: "http://127.0.0.1:3000", db: "garden" }, identity: { role: "author", in_world_self: "0", credential: { kind: "file", path: credential } }, defaults: {} };
	host.writeFile(checkedProfileFile(paths, "local"), serializePersonaProfile(profile));
	let count = 7n, resetAt: { toDate(): Date } | undefined, pending = false;
	const reducer = vi.fn(async () => {
		if (options.error) throw options.error;
		if (options.delayed) { pending = true; return; }
		count += options.increment ?? 1n; resetAt = { toDate: () => new Date("2026-12-15T01:00:00.000Z") };
	});
	const close = vi.fn();
	const world = {
		session: { readsAsPublisher: options.publisher ?? false, readsAsWorldAdmin: options.admin ?? true, conn: { reducers: { rResetWorld: reducer } } },
		run: async <T>(work: () => Promise<T>) => work(), close,
		snapshot: () => ({ config: { iter: () => [{ resetCount: count, lastResetAt: resetAt }] } }),
	} as unknown as WorldBinding;
	const open = vi.fn<typeof openWorldBinding>(async () => world);
	const sleep = vi.spyOn(host, "sleep").mockImplementation(async () => {
		if (pending) { count++; resetAt = { toDate: () => new Date("2026-12-15T01:00:00.000Z") }; pending = false; }
	});
	const services = createNodeWorldServices(host, "default", open);
	return { root, host, paths, services, open, close, reducer, profile, sleep, context: { host, signal: new AbortController().signal, config: {} } };
}
it.each([[false, false, "neither"], [true, false, "owner"], [true, true, "publisher"]] as const)("reports admin %s publisher %s as %s and closes once", async (admin, publisher, role) => {
	const f = fixture({ admin, publisher });
	expect(await f.services.inspect("local", f.context.signal)).toBe(role); expect(f.close).toHaveBeenCalledOnce(); expect(f.reducer).not.toHaveBeenCalled();
});
it.each([undefined, "https://other.example", "http://127.0.0.1:3000"])("uses the current login credential/settings with URL override %s without copying tokens", async url => {
	const f = fixture(); const credential = join(f.root, "login.json");
	const settings = { issuer: "https://issuer.example", client_id: "public", resource: "https://hosted.example" };
	const access_token = `e30.${Buffer.from(JSON.stringify({ iss: settings.issuer, sub: "user", aud: settings.resource, exp: 2_000_000_000 })).toString("base64url")}.private-signature`;
	writeOidcCredential(credential, { format: "spellkave-oidc-v1", ...settings, access_token, refresh_token: "private-refresh", expires_at: 2_000_000_000_000 });
	const login: PersonaProfile = { connection: { url: "", db: "" }, identity: { credential: { kind: "file", path: credential } }, defaults: {}, login: { issuer: settings.issuer, client_id: settings.client_id, audience: settings.resource } };
	f.host.writeFile(checkedProfileFile(f.paths, "default"), serializePersonaProfile(login));
	const outcome = await createWorldOperations(f.services).add.run({ database: "garden", ...(url ? { url } : {}) }, f.context);
	expect(outcome).toMatchObject({ kind: "ok", value: { url: url ?? settings.resource, db: "garden", role: "owner" } });
	expect(f.open).toHaveBeenCalledOnce(); expect(f.open.mock.calls[0]![0]).toEqual({ url: url ?? settings.resource, db: "garden" });
	expect(f.services.read("garden")?.login).toEqual(login.login);
	const saved = readFileSync(checkedProfileFile(f.paths, "garden"), "utf8");
	expect(saved).toContain(credential); expect(saved).not.toContain(access_token); expect(saved).not.toContain("private-refresh");
});
it("rechecks a changed destination at persistence and reset acquisition", async () => {
	const f = fixture(); const original = readFileSync(checkedProfileFile(f.paths, "local"), "utf8");
	expect(() => f.services.write("local", { ...f.profile, connection: { url: "https://elsewhere.example", db: "garden" } })).toThrow("another URL or database");
	await expect(f.services.reset("local", { url: f.profile.connection.url, db: "other" }, f.context.signal)).rejects.toThrow("another URL or database");
	expect(f.open).not.toHaveBeenCalled(); expect(readFileSync(checkedProfileFile(f.paths, "local"), "utf8")).toBe(original);
});
it("refuses non-admin before reducer dispatch and closes the connection", async () => {
	const f = fixture({ admin: false });
	await expect(f.services.reset("local", f.profile.connection, f.context.signal)).rejects.toMatchObject({ message: "you do not own this world" });
	expect(f.reducer).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledOnce();
});
it.each([false, true])("reports observed before/after metadata (delayed update: %s)", async delayed => {
	const f = fixture({ delayed });
	expect(await f.services.reset("local", f.profile.connection, f.context.signal)).toEqual({ previous_reset_count: "7", reset_count: "8", last_reset_at: "2026-12-15T01:00:00.000Z", reset_count_matches_expected: true });
	expect(f.reducer).toHaveBeenCalledExactlyOnceWith({}); expect(f.close).toHaveBeenCalledOnce();
	if (delayed) expect(f.sleep).toHaveBeenCalledOnce();
});
it("reports a non-unit counter increase plainly without retrying the reducer", async () => {
	const f = fixture({ increment: 2n });
	expect(await f.services.reset("local", f.profile.connection, f.context.signal)).toMatchObject({ reset_count: "9", reset_count_matches_expected: false, message: expect.stringContaining("did not increase by exactly one") });
	expect(f.reducer).toHaveBeenCalledOnce();
});
it.each([
	["AUTH-DIRECT-001", "you do not own this world"],
	["REDUCER-ERROR-001", "REDUCER-ERROR-001: reset refused; check world configuration and reset counter with the operator; nothing was changed"],
])("maps structured reset refusal %s and suppresses arbitrary server text", async (code, message) => {
	const error = new Error(JSON.stringify({ code, message: "private-static-bearer", retryable: false, details: null }));
	const f = fixture({ error });
	await expect(f.services.reset("local", f.profile.connection, f.context.signal)).rejects.toMatchObject({ message });
	expect(f.reducer).toHaveBeenCalledOnce(); expect(f.close).toHaveBeenCalledOnce();
});
it("distinguishes a host transaction abort from unknown connection outcomes", () => {
	expect(worldResetFailure(new WorldResetTransactionError(new Error("private-host-text"))).message).toBe("the reset did not fit in one transaction; nothing was changed");
	expect(worldResetFailure(new Error("connection lost")).message).toBe("Cannot confirm the reset result; inspect the world before retrying.");
});
it("aborted setup closes a connection returned late and never invokes the reducer", async () => {
	const f = fixture(); const controller = new AbortController();
	f.open.mockImplementationOnce(async () => { controller.abort(); return { close: f.close } as unknown as WorldBinding; });
	await expect(f.services.inspect("local", controller.signal)).rejects.toMatchObject({ reason: "aborted" });
	expect(f.close).toHaveBeenCalledOnce(); expect(f.reducer).not.toHaveBeenCalled();
});
it("times out metadata observation without retrying a successful reset or claiming rollback", async () => {
	const f = fixture({ increment: 0n }); let now = 0;
	vi.spyOn(f.host, "now").mockImplementation(() => now);
	f.sleep.mockImplementation(async () => { now += 1_000; });
	await expect(f.services.reset("local", f.profile.connection, f.context.signal)).rejects.toMatchObject({ message: "Reset completed, but updated reset metadata was not observed; inspect the world before retrying." });
	expect(f.reducer).toHaveBeenCalledOnce(); expect(f.close).toHaveBeenCalledOnce();
});
it("an existing matching profile keeps private settings when updated", () => {
	const f = fixture(); f.services.write("local", f.profile);
	expect(f.services.read("local")).toEqual(f.profile);
});
it("uses the normal Spacetime login fallback for legacy local profiles without a credential reference", async () => {
	const f = fixture();
	const profile = { ...f.profile, identity: { role: "author", in_world_self: "0" } };
	f.host.writeFile(checkedProfileFile(f.paths, "local"), serializePersonaProfile(profile));
	f.host.writeFile(join(f.root, ".config/spacetime/cli.toml"), 'spacetimedb_token = "private-static-bearer"\n');
	expect(await f.services.inspect("local", f.context.signal)).toBe("owner");
	expect(await f.services.reset("local", f.profile.connection, f.context.signal)).toMatchObject({ reset_count: "8" });
	expect(f.open.mock.calls[0]![1].token).toBe("private-static-bearer");
});

it.each([
	["invalid_target", "https://world.example", "world URL"],
	["invalid_request", "client_example", "world URL"],
	["invalid_grant", "https://world.example", "revoked"],
	["invalid_request", "https://world.example", "Check your login"],
	["network", "https://world.example", "network"],
])("explains %s for %s before attempting a connection", async (code, audience, hint) => {
	const f = fixture();
	const issuer = "https://issuer.example";
	writeOidcCredential(join(f.root, "private.token"), { format: "spellkave-oidc-v1", issuer, resource: audience,
		client_id: "public", access_token: crypto.randomUUID(), refresh_token: crypto.randomUUID(), expires_at: 0 });
	f.services.write("local", { ...f.profile, login: { issuer, client_id: "public", audience } });
	vi.spyOn(globalThis, "fetch").mockImplementation(async url => code === "network" ? Promise.reject(new Error()) : String(url).endsWith("/token")
		? Response.json({ error: code }, { status: 400 })
		: Response.json({ issuer, token_endpoint: issuer + "/token" }));
	const result = await createWorldOperations(f.services).list.run({}, f.context);
	expect(result).toMatchObject({ value: { worlds: [{ reachable: false, message: expect.stringContaining(hint) }] } });
	expect(f.open).not.toHaveBeenCalled();
});
