import { reportConnectionDiagnostic } from "../connection-diagnostics.ts";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invokeLiveReducer, SchemaInventoryError } from "@spellkave/world-client";
import { catalogueRefusal, refusalError } from "@spellkave/world-client/testing";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { openWorldBinding } from "../../world-binding.ts";
import { createWorldPublisherSqlReader } from "../../world-publisher.ts";
import { createAuthorProfile } from "../author-profile.ts";
import { openPlayerProvisioning } from "../player-provisioning.ts";

vi.mock("../../world-binding.ts", async (original) => ({ ...await original<object>(), openWorldBinding: vi.fn() }));
vi.mock("../../world-publisher.ts", () => ({ createWorldPublisherSqlReader: vi.fn() }));
vi.mock("@spellkave/world-client", async (original) => ({ ...await original<object>(), invokeLiveReducer: vi.fn() }));
const roots: string[] = [];
afterEach(() => { vi.unstubAllGlobals(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
beforeEach(() => vi.resetAllMocks());

async function setup() {
	const root = mkdtempSync(join(tmpdir(), "sk-provision-")); roots.push(root);
	const operator = join(root, "operator.token"); writeFileSync(operator, "synthetic-operator-token");
	const query = vi.fn(async (_sql: string): Promise<Record<string, unknown>[]> => [{ entity_id: 18446744073709551615n }]);
	query.mockResolvedValueOnce([{ entity_id: 18446744073709551615n }]).mockResolvedValue([{ actor_id: 18446744073709551615n }]);
	const close = vi.fn(); const controller = new AbortController();
	const world = { close, signal: new AbortController().signal, assertOpen() {}, session: { conn: {} }, async run<T>(work: () => Promise<T>) { return work(); } };
	vi.mocked(openWorldBinding).mockResolvedValue(world as unknown as Awaited<ReturnType<typeof openWorldBinding>>);
	vi.mocked(createWorldPublisherSqlReader).mockReturnValue(query);
	const http = vi.fn(async () => Response.json({ identity: "b".repeat(64), token: "synthetic-player-token" })); vi.stubGlobal("fetch", http);
	const options = { url: "http://world.invalid:3000", db: "named-world", operatorCredentialFile: operator, signal: controller.signal };
	const provision = await openPlayerProvisioning(options);
	return { root, query, http, close, controller, options, provision };
}

it("uses explicit authority, lossless decimal IDs, and a private durable credential handle", async () => {
	const h = await setup();
	expect(await h.provision.client.lookup("fixture/hero")).toEqual({ actor: "18446744073709551615" });
	expect(h.query.mock.calls[1]![0]).toContain("current_body = 18446744073709551615");
	const minted = await h.provision.client.mint(); const credential = join(h.root, "persona/credential.token");
	minted.persist(credential);
	expect(statSync(credential).mode & 0o777).toBe(0o600); expect(statSync(join(h.root, "persona")).mode & 0o777).toBe(0o700);
	expect(readFileSync(credential, "utf8")).toBe("synthetic-player-token");
	expect(() => minted.persist(credential)).toThrow("already persisted");
	expect(await h.provision.client.bind("18446744073709551615", minted.identity)).toBe("bound");
	expect(invokeLiveReducer).toHaveBeenCalledWith({}, "rBindActorIdentity", { actorId: 18446744073709551615n, identityHex: "b".repeat(64), role: "primary", provenance: "person" });
	minted.discard(); expect(existsSync(credential)).toBe(false); h.provision.close(); expect(h.close).toHaveBeenCalledOnce();
	expect(JSON.stringify({ minted, provision: h.provision })).not.toContain("synthetic-player-token");
});

it("refuses an occupied credential path without overwriting it", async () => {
	const h = await setup(); const path = join(h.root, "existing"); writeFileSync(path, "keep");
	const minted = await h.provision.client.mint(); expect(() => minted.persist(path)).toThrow("exclusively persist");
	minted.discard(); expect(readFileSync(path, "utf8")).toBe("keep"); h.provision.close();
});

it.each([{ rows: [] }, { rows: [{ entity_id: 1n }, { entity_id: 2n }] }])("refuses absent or ambiguous authored entities", async ({ rows }) => {
	const h = await setup(); h.query.mockReset().mockResolvedValue(rows);
	const result = await h.provision.client.lookup("fixture/hero"); expect(result).toHaveProperty("rejected");
	expect(h.http).not.toHaveBeenCalled(); h.provision.close();
});

it("classifies a catalogue refusal and keeps raw response text out of the result", async () => {
	const h = await setup(); const refusal = catalogueRefusal("IDENTITY-ERROR-001");
	vi.mocked(invokeLiveReducer).mockRejectedValueOnce(refusalError(refusal.code, { ...refusal, message: "synthetic-secret-response" }));
	expect(await h.provision.client.bind("1", "b".repeat(64))).toBe("rejected");
	vi.mocked(invokeLiveReducer).mockRejectedValueOnce(new Error("synthetic-secret-response"));
	expect(await h.provision.client.bind("1", "b".repeat(64))).toBe("unobserved"); h.provision.close();
});

it("redacts malformed mint responses and cancels the setup connection", async () => {
	const h = await setup(); h.http.mockResolvedValue(Response.json({ identity: "not-an-identity", token: "synthetic-player-token" }));
	const error = await h.provision.client.mint().catch((e: Error) => e);
	expect(error).toBeInstanceOf(Error); expect(String(error)).not.toContain("synthetic-player-token"); expect(JSON.stringify(error)).not.toContain("synthetic-player-token");
	h.controller.abort(); expect(h.close).toHaveBeenCalledOnce(); h.provision.close();
});

it.each([false, true])("author creation uses only the credential reference; collision=%s", async (collision) => {
	const readFile = vi.fn(() => { throw new Error("Operation must not read an operator bearer"); });
	const writeFile = vi.fn();
	const outcome = await createAuthorProfile.run({ name: "operator", url: "http://world.invalid", db: "world", credential_file: "/fixtures/operator.token", profile_file: "/fixtures/operator.toml" }, {
		host: { ...createMemoryOperationHost(), readFile, exists: (path) => path.endsWith(".token") || collision, writeFile },
		config: {}, signal: new AbortController().signal,
	});
	expect(readFile).not.toHaveBeenCalled();
	expect(outcome.kind).toBe(collision ? "rejected" : "ok");
	if (collision) expect(writeFile).not.toHaveBeenCalled();
	else expect(writeFile).toHaveBeenCalledWith("/fixtures/operator.toml", expect.stringContaining("/fixtures/operator.token"), { exclusive: true });
});


it("preserves schema inventory refusal details without endpoint or bearer secrets", async () => {
	const h = await setup(); h.provision.close();
	vi.mocked(openWorldBinding).mockRejectedValueOnce(new SchemaInventoryError(
		"Schema inventory unknown section 'ViewPrimaryKeys': https://operator:synthetic-operator-token@world.invalid/schema?version=10",
	));
	await expect(openPlayerProvisioning(h.options)).rejects.toMatchObject({
		reason: "connection",
		message: "Cannot open the operator setup connection. Schema inventory unknown section 'ViewPrimaryKeys'",
	});
	vi.mocked(openWorldBinding).mockRejectedValueOnce(new Error("synthetic-operator-token"));
	await expect(openPlayerProvisioning(h.options)).rejects.toMatchObject({
		reason: "connection", message: "Cannot open the operator setup connection.",
	});
});


it("uses a private profile resolver as the operator for connection, inspection and binding", async () => {
	const h = await setup(); h.provision.close();
	const bearer = "synthetic-resolved-operator", resolveOperatorCredential = vi.fn(() => bearer);
	const options = { url: "https://hosted.invalid", db: "hosted-world", signal: h.options.signal, operatorProfileName: "operator", resolveOperatorCredential };
	const provision = await openPlayerProvisioning(options);
	expect(resolveOperatorCredential).toHaveBeenCalledOnce();
	expect(openWorldBinding).toHaveBeenLastCalledWith(options, expect.objectContaining({ token: bearer, onDiagnostic: reportConnectionDiagnostic }));
	expect(createWorldPublisherSqlReader).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ token: bearer }));
	expect(await provision.client.bind("1", "b".repeat(64))).toBe("bound");
	expect(JSON.stringify({ options, provision })).not.toContain(bearer);
	provision.close();
});

it("redacts profile resolution failures before opening an operator connection", async () => {
	const h = await setup(); h.provision.close(); vi.mocked(openWorldBinding).mockClear();
	await expect(openPlayerProvisioning({ url: h.options.url, db: h.options.db, signal: h.options.signal, operatorProfileName: "operator",
		resolveOperatorCredential() { throw new Error("synthetic-secret-error"); },
	})).rejects.toMatchObject({ reason: "configuration", message: 'Cannot resolve the credential of operator profile "operator": credential lookup or validation failed.' });
	expect(openWorldBinding).not.toHaveBeenCalled();
});
