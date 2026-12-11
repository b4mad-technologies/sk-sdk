import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { appConfigFile, checkedProfileFile, serializePersonaProfile } from "@spellkave/world-client";
import { resolveCliPaths, writeCurrentContext, writeLastUsedProfile } from "@spellkave/world-client/node";
import { assertLocalPublisherTarget, resolvePiProfile, SeatUnavailable } from "../profile.ts";

let home: string;
let env: NodeJS.ProcessEnv;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "pi-profiles-")); env = { SPELLKAVE_HOME: home }; });
afterEach(() => rmSync(home, { recursive: true, force: true }));
function profile(name: string, actor = "hero") {
	const token = join(home, `${name}.token`); writeFileSync(token, "private-profile-token", { mode: 0o600 });
	const file = checkedProfileFile(resolveCliPaths({ env }), name); mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, serializePersonaProfile({ connection: { url: "http://127.0.0.1:3000", db: name },
		identity: { role: "player", in_world_self: actor, credential: { kind: "file", path: token } }, defaults: {} }));
}
describe("normal sk configuration (offline)", () => {
	it("explicit profile wins over environment and resolves the credential file privately", () => {
		profile("chosen");
		env.SPELLKAVE_URL = "https://other.invalid"; env.SPELLKAVE_DB = "other"; env.SPELLKAVE_CONNECT_TOKEN = "unrelated";
		expect(resolvePiProfile("PLAYER", "chosen", env)).toEqual({ profileName: "chosen", url: "http://127.0.0.1:3000", db: "chosen", actorId: "hero", token: "private-profile-token" });
	});
	it("re-reads a missing selected seat and then a newly provisioned profile", () => {
		expect(() => resolvePiProfile("PLAYER", "new-seat", env)).toThrow(SeatUnavailable);
		profile("new-seat"); expect(resolvePiProfile("PLAYER", "new-seat", env).actorId).toBe("hero");
	});
	it("uses PLAYER last-used, with the environment fast path", () => {
		profile("remembered"); writeLastUsedProfile(resolveCliPaths({ env }), "remembered");
		expect(resolvePiProfile("PLAYER", undefined, env).db).toBe("remembered");
		env.SPELLKAVE_URL = "https://environment.invalid"; env.SPELLKAVE_DB = "env";
		env.SPELLKAVE_ACTOR = "env-actor"; env.SPELLKAVE_CONNECT_TOKEN = "env-token";
		expect(resolvePiProfile("PLAYER", undefined, env)).toMatchObject({ db: "env", actorId: "env-actor", token: "env-token" });
	});
	it("uses the PLAYER app default without a last-used seat", () => {
		profile("default-seat");
		writeFileSync(appConfigFile(resolveCliPaths({ env })), 'default_profile = "default-seat"\n');
		expect(resolvePiProfile("PLAYER", undefined, env).db).toBe("default-seat");
	});
	it("uses AUTHOR context unless explicit environment target wins", () => {
		profile("context", "0"); writeCurrentContext(resolveCliPaths({ env }), "context");
		expect(resolvePiProfile("AUTHOR", undefined, env).db).toBe("context");
		env.SPELLKAVE_URL = "http://localhost:3000"; env.SPELLKAVE_DB = "env"; env.SPELLKAVE_CONNECT_TOKEN = "env-token";
		expect(resolvePiProfile("AUTHOR", undefined, env).db).toBe("env");
	});
	it("never falls back to another bearer when the selected credential is unreadable", () => {
		profile("chosen"); rmSync(join(home, "chosen.token")); env.SPELLKAVE_CONNECT_TOKEN = "unrelated";
		expect(() => resolvePiProfile("PLAYER", "chosen", env)).toThrow();
	});
	it.each(["https://hosted.invalid", "http://127.0.0.1.evil.invalid", "https://localhost", "http://localhost/path", "http://localhost/?x=1", "http://user:pass@localhost", "http://localhost/#fragment"])("refuses publisher target %s", url => {
		expect(() => assertLocalPublisherTarget(url)).toThrow();
	});
	it.each(["http://127.0.0.1:3000", "http://localhost:3000/", "http://[::1]:3000"])("accepts explicit loopback target %s", url => {
		expect(() => assertLocalPublisherTarget(url)).not.toThrow();
	});
});


it("names a missing AUTHOR profile and points to context discovery", () => {
	expect(() => resolvePiProfile("AUTHOR", "missing", env)).toThrow('Profile "missing": not found. Run sk config get-contexts');
});
it("names the automatically selected profile and redacts unreadable credential failures", () => {
	profile("context"); writeCurrentContext(resolveCliPaths({ env }), "context");
	rmSync(join(home, "context.token"));
	let error: unknown;
	try { resolvePiProfile("AUTHOR", undefined, env); } catch (caught) { error = caught; }
	expect(String(error)).toContain('Profile "context": no readable credentials');
	expect(String(error)).toContain("sk config get-contexts");
	expect(String(error)).not.toContain(home);
});
