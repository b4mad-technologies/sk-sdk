import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, enqueueAndWaitManifestApply, subscribeLiveManifestApplyWait } from "@spellkave/world-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../cli";
import { collect } from "./helpers";

vi.mock("@spellkave/world-client", async (original) => ({
	...(await original<typeof import("@spellkave/world-client")>()),
	connect: vi.fn(),
	enqueueAndWaitManifestApply: vi.fn(),
	subscribeLiveManifestApplyWait: vi.fn(),
}));

let home: string;
let session: { authenticatedToken: string; disconnect: ReturnType<typeof vi.fn> };
let warnings: ReturnType<typeof vi.spyOn>;
const sqlFetch = vi.fn();
const handle = (rows: object[]) => ({ iter: () => rows });

beforeEach(() => {
	vi.clearAllMocks();
	home = mkdtempSync(join(tmpdir(), "sk-inspection-"));
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPELLKAVE_URL", "http://node.test");
	vi.stubEnv("SPELLKAVE_DB", "test-world");
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", "test-token");
	warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.stubGlobal("fetch", sqlFetch);
	sqlFetch.mockReset().mockRejectedValue(new Error("untrusted transport details"));
	const live = {
		ready: Promise.resolve(), readsAsPublisher: true, authenticatedToken: "test-token",
		authenticatedIdentity: { toHexString: () => "a".repeat(64) }, grantProtocolSupported: true,
		disconnect: vi.fn(), currentWorldTick: () => 10n,
		conn: { db: {
			roleDefinition: handle([{ roleId: "dm", bundleId: "test", displayName: "DM", description: "DM", capabilityIds: [] }]),
			roleAggregation: handle([]), capabilityDefinition: handle([]),
			roleBinding: handle([{ bindingId: "test/binding", bundleId: "test", description: "", extentKindRef: "world", extentRef: "", presenceEntityId: 10n, roleId: "dm", subject: "a".repeat(64) }]),
			actor: handle([{ actorId: 1n, currentBody: 10n }]),
		} },
	};
	session = live;
	vi.mocked(connect).mockResolvedValue(live as unknown as Awaited<ReturnType<typeof connect>>);
	vi.mocked(subscribeLiveManifestApplyWait).mockResolvedValue(undefined);
	vi.mocked(enqueueAndWaitManifestApply).mockResolvedValue({ ok: true });
});
afterEach(() => {
	vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
	rmSync(home, { recursive: true, force: true });
});

describe("optional publisher HTTP inspection in the production connector", () => {
	it.each(["toon", "jsonl", "human"])("requires --tag before connecting for summary (%s)", async (format) => {
		const captured = collect();
		expect(await runCli(["--format", format, "explore", "summary"], captured.io)).toBe(1);
		expect([...captured.out, ...captured.err].join("\n")).toContain("--tag is required");
		expect(connect).not.toHaveBeenCalled();
	});

	it.each(["transport", "HTTP refusal", "empty token"])("keeps unrelated commands connected after %s", async (failure) => {
		if (failure === "HTTP refusal") sqlFetch.mockResolvedValue(new Response("private response body", { status: 403 }));
		if (failure === "empty token") session.authenticatedToken = "";
		const captured = collect();
		const exit = await runCli(["--format", "jsonl", "--live", "apply_manifest_delta", "--toml", 'schema_version = "1.0.0"'], captured.io);
		expect(exit).toBe(0);
		expect(enqueueAndWaitManifestApply).toHaveBeenCalled();
		expect(warnings).toHaveBeenCalledTimes(1);
		expect(warnings.mock.calls[0]?.[0]).toContain("publisher inspection unavailable:");
		expect(session.disconnect).toHaveBeenCalledOnce();
		expect(captured.out.join("\n")).not.toContain("untrusted transport details");
	});

	it.each([["get", "entities"], ["describe", "test/item"]])("reports unavailable inspection at instance use: %s", async (...args) => {
		const captured = collect();
		expect(await runCli(["--format", "jsonl", ...args], captured.io)).toBe(2);
		expect(captured.out.join("\n")).toContain("reader_unavailable");
		expect(captured.out.join("\n")).toContain("publisher inspection table raw_manifest_authored_entity: publisher SQL transport failed");
		expect(warnings).toHaveBeenCalledTimes(1);
	});

	it.each(["toon", "jsonl", "human"])("explores an empty publisher world without graph admission (%s)", async (format) => {
		sqlFetch.mockImplementation(async (_url, init) => new Response(JSON.stringify([{
			schema: { elements: [{ name: { some: "world_instance_id" }, algebraic_type: { String: [] } }] },
			rows: init.body === "SELECT * FROM config" ? [["fresh-world"]] : [],
		}])));
		const captured = collect();
		expect(await runCli(["--format", format, "--live", "explore", "summary", "--tag", "garden.creature", "--source", "live"], captured.io)).toBe(0);
		expect(captured.out.join("\n")).not.toContain("reader_unavailable");
		expect(warnings).not.toHaveBeenCalled();
		expect(sqlFetch.mock.calls.some(([, init]) => init.body === "SELECT * FROM raw_place_node")).toBe(true);
		expect(session.disconnect).toHaveBeenCalledOnce();
	});

	it.each(["toon", "jsonl", "human"])("reports the publisher reader cause in exploration (%s)", async (format) => {
		const captured = collect();
		expect(await runCli(["--format", format, "--live", "explore", "summary", "--tag", "garden.creature"], captured.io)).toBe(2);
		expect(captured.out.join("\n")).toContain("publisher inspection table");
		expect(captured.out.join("\n")).toContain("raw_manifest_authored_entity: publisher SQL transport failed");
		expect(captured.out.join("\n")).not.toContain("untrusted transport details");
	});

	it("reports unavailable identity inspection when explaining a realised binding", async () => {
		const captured = collect();
		await runCli(["--format", "jsonl", "explain", "binding", "test/binding", "--source", "live"], captured.io);
		expect(captured.out.join("\n")).toContain("publisher inspection unavailable:");
		expect(warnings).toHaveBeenCalledTimes(1);
	});

	it("does not attempt private SQL or warn for a vocabulary-only publisher command", async () => {
		const captured = collect();
		expect(await runCli(["--format", "jsonl", "explain", "role", "dm", "--source", "live"], captured.io)).toBe(0);
		expect(sqlFetch).not.toHaveBeenCalled();
		expect(warnings).not.toHaveBeenCalled();
		expect(subscribeLiveManifestApplyWait).not.toHaveBeenCalled();
		expect(session.disconnect).toHaveBeenCalledOnce();
	});
});
