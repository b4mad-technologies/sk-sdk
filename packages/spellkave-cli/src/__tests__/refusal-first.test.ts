import { join } from "node:path";
import { decode } from "@toon-format/toon";
import { serializePersonaProfile } from "@spellkave/world-client";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { afterEach, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";
import { createRecordIo, renderHumanRecord } from "../output.ts";
import { collect } from "./helpers.ts";

// All commands stay offline, including destination checks before provisioning.
afterEach(() => vi.unstubAllEnvs());
function fixture() {
	const home = "/refusal-first";
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "");
	const host = createMemoryOperationHost({ cwd: home, env: { SPELLKAVE_HOME: home }, files: {
		[join(home, "config/profiles/ada.toml")]: "existing profile",
		[join(home, "config/profiles/operator.toml")]: serializePersonaProfile({ connection: { url: "http://offline.invalid", db: "fixture" },
			identity: { role: "author", in_world_self: "0", credential: { kind: "inline", value: "synthetic-operator" } }, defaults: {} }),
		[join(home, "operator.token")]: "synthetic-operator",
	} });
	const connect = vi.fn(async () => { throw new Error("must not connect"); });
	return { host, connect };
}
const player = ["config", "create-player", "ada", "--url", "http://offline.invalid", "--db", "fixture", "--body", "fixture/hero", "--operator-credential-file", "operator.token"];

it.each([player, ["player", "create", "ada", "--body", "fixture/hero", "--operator-profile", "operator"]])("puts an existing-profile refusal first for %j", async (...argv) => {
	const { host, connect } = fixture(), capture = collect();
	const code = await runCli(argv, capture.io, connect, undefined, { host, openPlayerProvisioning: connect });
	const summary = "Refused: destination_exists: Profile or credential destination already exists.";
	expect(code).toBe(2);
	expect(capture.out[0]).toBe(summary);
	expect(capture.err).toContain(summary);
	expect(connect).not.toHaveBeenCalled();
	expect(host.readFile("/refusal-first/config/profiles/ada.toml")).toBe("existing profile");
});

it("puts an existing author-profile refusal first", async () => {
	const { host, connect } = fixture(), capture = collect();
	expect(await runCli(["config", "create-author", "ada", "--url", "http://offline.invalid", "--db", "fixture", "--credential-file", "operator.token"], capture.io, connect, undefined, { host })).toBe(2);
	expect(capture.out[0]).toMatch(/^Refused: destination_exists:/);
	expect(capture.err).toContain(capture.out[0]);
	expect(connect).not.toHaveBeenCalled();
});

it("puts an offline tool refusal first and mirrors it to stderr", async () => {
	const { host, connect } = fixture(), capture = collect();
	expect(await runCli(["eval", "1 +", "--kind", "int"], capture.io, connect, undefined, { host })).toBe(2);
	expect(capture.out[0]).toMatch(/^Refused: .+/);
	expect(capture.err).toContain(capture.out[0]);
	expect(connect).not.toHaveBeenCalled();
});

it("puts a file failure first and mirrors it to stderr", async () => {
	const { host, connect } = fixture(), capture = collect();
	expect(await runCli(["validate", "missing.toml"], capture.io, connect, undefined, { host,
		fileServices: { validate: async () => { throw new Error("Cannot read missing.toml"); } } as never,
	})).toBe(1);
	expect(capture.out[0]).toBe("Error: Cannot read missing.toml");
	expect(capture.err).toContain(capture.out[0]);
	expect(connect).not.toHaveBeenCalled();
});

it.each(["json", "jsonl", "toon"] as const)("preserves the existing refusal document and stderr in %s", async format => {
	const { host, connect } = fixture(), capture = collect();
	expect(await runCli(["--format", format, ...player], capture.io, connect, undefined, { host, openPlayerProvisioning: connect })).toBe(2);
	const expected = { kind: "operation_result", operation: "create-player", outcome: {
		kind: "rejected", code: "destination_exists", message: "Profile or credential destination already exists.",
	} };
	expect(format === "toon" ? decode(capture.out.join("\n")) : JSON.parse(capture.out.join("\n"))).toEqual(expected);
	if (format !== "toon") expect(capture.out).toEqual([JSON.stringify(expected)]);
	expect(capture.err).toEqual([]);
});

it.each([
	{ kind: "tool_result", ok: false, details: { code: "denied", message: "No\naccess" } },
	{ kind: "operation_result", operation: "probe", outcome: { kind: "rejected", code: "denied", message: "No\naccess" } },
])("summarizes failed records before headings without wrapping: %j", record => {
	const capture = collect({ stdoutColumns: 40 });
	createRecordIo(capture.io, "text").record(record);
	expect(capture.out[0]).toBe("Refused: denied: No access");
	expect(capture.err).toEqual([capture.out[0]]);
	expect(renderHumanRecord(record, { width: 40 })[0]).toBe(capture.out[0]);
});

it("keeps long table overviews compact and points to complete records", () => {
	const capture = collect();
	createRecordIo(capture.io, "text").record({ rows: Array.from({ length: 60 }, (_, i) => ({ id: i, description: "A short description" })) });
	expect(capture.out.join("\n")).toContain("40 more rows");
	expect(capture.out.join("\n")).toContain("--format json");
	expect(capture.out.join("\n").length).toBeLessThan(8000);
});

it.each(["json", "jsonl", "toon"] as const)("keeps failed tool and error records unchanged in %s", format => {
	for (const record of [
		{ kind: "tool_result", ok: false, details: { code: "denied", message: "No access" } },
		{ kind: "error", scope: "infra", message: "Cannot read file" },
	]) {
		const capture = collect();
		createRecordIo(capture.io, format).record(record);
		expect(format === "toon" ? decode(capture.out.join("\n")) : JSON.parse(capture.out.join("\n"))).toEqual(record);
		if (format !== "toon") expect(capture.out).toEqual([JSON.stringify(record)]);
		expect(capture.err).toEqual([]);
	}
});

it("keeps long summaries on one line and still reports an error after refusal details", () => {
	const capture = collect({ stdoutColumns: 40 }), sink = createRecordIo(capture.io, "text");
	const message = "This request was refused because the profile already exists and must be preserved.";
	sink.rejected?.("destination_exists", message);
	sink.record({ kind: "details", path: "profile.toml" });
	sink.record({ kind: "error", message: "Cleanup\nfailed" });
	expect(capture.out[0]).toBe(`Refused: destination_exists: ${message}`);
	expect(capture.err).toEqual([capture.out[0], "Error: Cleanup failed"]);
	expect(capture.out).toContain("Error: Cleanup failed");
});
