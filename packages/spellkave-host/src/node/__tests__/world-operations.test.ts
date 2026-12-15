import { expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createWorldOperations, type WorldManagementServices } from "../../world-operations.ts";
import type { PersonaProfile } from "@spellkave/world-client/profiles";

const context = { host: createMemoryOperationHost(), signal: new AbortController().signal, config: {} };
const profile = (url = "https://world.example", db = "garden"): PersonaProfile => ({ connection: { url, db }, identity: {}, defaults: {} });
export function fakeServices() {
	const files = new Map<string, PersonaProfile>();
	const login = { url: "https://world.example", identity: { credential: { kind: "file" as const, path: "/private/oidc.json" } }, login: { issuer: "https://issuer.example", audience: "https://world.example", client_id: "public-cli" } };
	const services = {
		login: vi.fn(() => login as ReturnType<WorldManagementServices["login"]>), names: () => [...files.keys()],
		read: (name: string) => files.get(name), write: vi.fn((name: string, value: PersonaProfile) => { files.set(name, value); }),
		inspect: vi.fn<WorldManagementServices["inspect"]>(async () => "owner"),
		reset: vi.fn<WorldManagementServices["reset"]>(async () => ({ previous_reset_count: "4", reset_count: "5", last_reset_at: "2026-12-15T00:00:00.000Z", reset_count_matches_expected: true })),
	} satisfies WorldManagementServices;
	return { files, services, operations: createWorldOperations(services) };
}
it.each([undefined, "my-world"])("adds a profile with default/explicit naming: %s", async name => {
	const { files, services, operations } = fakeServices();
	const outcome = await operations.add.run({ database: "garden", ...(name ? { profile: name } : {}) }, context);
	expect(outcome).toMatchObject({ kind: "ok", value: { profile: name ?? "garden", db: "garden", url: "https://world.example", role: "owner", world_admin: true } });
	expect(files.get(name ?? "garden")?.identity.credential).toEqual({ kind: "file", path: "/private/oidc.json" });
	expect(services.inspect).toHaveBeenCalledExactlyOnceWith(name ?? "garden", context.signal);
});
it.each(["https://other.example/tenant/", "http://127.0.0.1:3000", "http://localhost:3001", "http://[::1]:3002"])("adds an override using the current login credential and settings: %s", async url => {
	const { files, services, operations } = fakeServices();
	expect(await operations.add.run({ database: "garden", url }, context)).toMatchObject({ kind: "ok", value: { url, db: "garden", reachable: true } });
	expect(files.get("garden")).toMatchObject({ connection: { url, db: "garden" }, identity: services.login()!.identity, login: services.login()!.login });
});
it.each([
	"http://world.example", "http://127.0.0.2:3000", "http://localhost.example", "http://127.1:3000", "http://2130706433:3000",
	"https://user:secret@world.example", "http://user:secret@localhost", "https://world.example?key=secret", "https://world.example#fragment",
	"https://world.example?", "https://world.example#", "ftp://localhost", "not a URL",
])("refuses an unsafe override before writing or connecting: %s", async url => {
	const { services, operations } = fakeServices();
	await expect(operations.add.run({ database: "garden", url }, context)).rejects.toMatchObject({ reason: "configuration", message: expect.stringContaining("World URL must use HTTPS") });
	expect(services.write).not.toHaveBeenCalled(); expect(services.inspect).not.toHaveBeenCalled();
});
it("validates the default login resource as a world URL", async () => {
	const { services, operations } = fakeServices();
	services.login.mockReturnValue({ ...services.login()!, url: "http://remote.example" });
	await expect(operations.add.run({ database: "garden" }, context)).rejects.toMatchObject({ reason: "configuration" });
	expect(services.write).not.toHaveBeenCalled();
});
it.each([["https://other.example", "garden"], ["https://world.example", "other"]])("refuses override conflicts against the existing URL/database: %s %s", async (url, db) => {
	const { files, services, operations } = fakeServices(); files.set("home", profile("https://world.example", "garden"));
	await expect(operations.add.run({ database: db, profile: "home", url }, context)).rejects.toMatchObject({ message: expect.stringContaining("another URL or database") });
	expect(services.write).not.toHaveBeenCalled(); expect(services.inspect).not.toHaveBeenCalled();
});
it.each([undefined, "http://127.0.0.1:3000"])("requires login before writing or connecting with override %s", async url => {
	const { services, operations } = fakeServices(); services.login.mockReturnValue(undefined);
	await expect(operations.add.run({ database: "garden", ...(url ? { url } : {}) }, context)).rejects.toMatchObject({ message: "sign in first: sk login" });
	expect(services.write).not.toHaveBeenCalled(); expect(services.inspect).not.toHaveBeenCalled();
});
it.each(["../escape", ".hidden", "bad/name", "bad\\name"])("refuses unsafe names: %s", async name => {
	const { services, operations } = fakeServices();
	await expect(operations.add.run({ database: "garden", profile: name }, context)).rejects.toMatchObject({ reason: "configuration" });
	expect(services.write).not.toHaveBeenCalled();
});
it.each([["https://elsewhere.example", "garden"], ["https://world.example", "other"]])("never overwrites another destination: %s %s", async (url, db) => {
	const { files, services, operations } = fakeServices(); const original = profile(url, db); files.set("garden", original);
	await expect(operations.add.run({ database: "garden" }, context)).rejects.toMatchObject({ reason: "configuration", message: expect.stringContaining("another URL or database") });
	expect(files.get("garden")).toBe(original); expect(services.write).not.toHaveBeenCalled(); expect(services.inspect).not.toHaveBeenCalled();
});
it("keeps identity/body/defaults on an existing matching profile and uses current login", async () => {
	const { files, operations } = fakeServices();
	files.set("garden", { ...profile(), identity: { role: "player", in_world_self: "42" }, defaults: { mode: "text" } });
	await operations.add.run({ database: "garden" }, context);
	expect(files.get("garden")).toMatchObject({ identity: { role: "player", in_world_self: "42", credential: { kind: "file", path: "/private/oidc.json" } }, defaults: { mode: "text" } });
});
it("lists all roles and keeps unreachable profiles without leaking errors", async () => {
	const { files, services, operations } = fakeServices();
	for (const name of ["owner", "publisher", "neither", "offline", "broken"]) files.set(name, profile());
	files.set("broken", profile("", ""));
	services.inspect.mockImplementation(async name => { if (name === "offline") throw new Error("private-token"); return name as "owner" | "publisher" | "neither"; });
	const outcome = await operations.list.run({}, context);
	expect(outcome).toMatchObject({ kind: "ok", value: { worlds: [
		{ profile: "owner", reachable: true, role: "owner", world_admin: true },
		{ profile: "publisher", reachable: true, role: "publisher", world_admin: true },
		{ profile: "neither", reachable: true, role: "neither", world_admin: false },
		{ profile: "offline", reachable: false }, { profile: "broken", reachable: false },
	] } });
	expect(JSON.stringify(outcome)).not.toContain("private-token");
});
it.each(["Garden", "garden ", "other"])("refuses an inexact database confirmation: %s", async confirm => {
	const { files, services, operations } = fakeServices(); files.set("home", profile());
	await expect(operations.reset.run({ profile: "home", confirm }, context)).rejects.toMatchObject({ message: expect.stringContaining("exactly") });
	expect(services.reset).not.toHaveBeenCalled();
});
it("reset returns safe counters/time and permits local profiles", async () => {
	const { files, services, operations } = fakeServices(); files.set("local", profile("http://127.0.0.1:3000"));
	expect(await operations.reset.run({ profile: "local", confirm: "garden" }, context)).toMatchObject({ kind: "ok", value: { profile: "local", url: "http://127.0.0.1:3000", previous_reset_count: "4", reset_count: "5", last_reset_at: "2026-12-15T00:00:00.000Z" } });
	expect(services.reset).toHaveBeenCalledExactlyOnceWith("local", { url: "http://127.0.0.1:3000", db: "garden" }, context.signal);
});
it("aborted invocation performs no effects", async () => {
	const { services, operations } = fakeServices(); const controller = new AbortController(); controller.abort();
	await expect(operations.add.run({ database: "garden" }, { ...context, signal: controller.signal })).rejects.toMatchObject({ reason: "aborted" });
	expect(services.login).not.toHaveBeenCalled();
});
it.each([
	["not_world_admin", "you do not own this world"],
	["reset_transaction_aborted", "the reset did not fit in one transaction; nothing was changed"],
	["reset_refused", "REDUCER-ERROR-001: reset refused; nothing was changed"],
] as const)("returns a typed operation rejection for %s", async (code, message) => {
	const { WorldResetRefused } = await import("../../world-operations.ts");
	const { files, services, operations } = fakeServices(); files.set("garden", profile());
	services.reset.mockRejectedValue(new WorldResetRefused(code, message));
	expect(await operations.reset.run({ profile: "garden", confirm: "garden" }, context)).toEqual({ kind: "rejected", code, message });
});
