import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNodeOperationHost } from "@spellkave/cli-plugin";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";

const AUTHOR = "a".repeat(64), PLAYER = "b".repeat(64), OTHER = "c".repeat(64);
const tag = (name: string) => ({ tag: name, value: {} });
const binding = (identity: string, over: Record<string, unknown> = {}) => ({ actor_id: 7n, identity, role: "primary", provenance: tag("Person"), ...over });
const evaluation = (over: Record<string, unknown> = {}) => ({ acting_identity: PLAYER, kind: tag("Affordance"), status: tag("Succeeded"), ...over });

/** Rows of the three tables the check reads, behind the publisher SQL port. */
function world(bindings: object[], evaluations: object[]) {
	const close = vi.fn();
	const query = vi.fn(async (sql: string): Promise<Record<string, unknown>[]> => {
		if (sql === "SELECT * FROM raw_actor_identity") return bindings as Record<string, unknown>[];
		if (sql === "SELECT current_body FROM actor WHERE actor_id = 7") return [{ current_body: 42n }];
		if (sql === "SELECT * FROM raw_evaluation_provenance WHERE owner_body_entity_id = 42") return evaluations as Record<string, unknown>[];
		throw new Error(`unexpected query: ${sql}`);
	});
	return { close, query, open: vi.fn(async () => ({ identity: AUTHOR, query, close })) };
}

let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "sk-tutorial-"));
	// runCli reads the process environment for its own config, apart from the injected host.
	vi.stubEnv("SPELLKAVE_HOME", home);
	mkdirSync(join(home, "config/profiles"), { recursive: true });
	writeFileSync(join(home, "config/profiles/author.toml"),
		'[connection]\nurl = "http://127.0.0.1:1"\ndb = "workshop"\n[identity]\nrole = "author"\nin_world_self = "0"\ncredential = { kind = "env_var", name = "TUTORIAL_TOKEN" }\n[defaults]\n');
});
afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(home, { recursive: true, force: true });
});

async function sk(argv: string[], open: ReturnType<typeof world>["open"]) {
	const lines: string[] = [];
	const io = { out: (line: string) => lines.push(line), err: (line: string) => lines.push(line) };
	const code = await runCli(["--format", "jsonl", ...argv], io, undefined, undefined, {
		openTutorialReader: open, plugins: { entries: [], load: async () => { throw new Error("no plugins"); } },
		host: createNodeOperationHost({ SPELLKAVE_HOME: home, TUTORIAL_TOKEN: "secret" }, home),
	});
	const records = lines.filter(line => line.startsWith("{")).map(line => JSON.parse(line) as Record<string, any>);
	return { code, records, text: lines.join("\n") };
}
const check = (open: ReturnType<typeof world>["open"]) => sk(["tutorial", "check", "first-world", "author"], open);
const verdicts = (record: Record<string, any>) => Object.fromEntries(record.checks.map((entry: { name: string; pass: boolean }) => [entry.name, entry.pass]));

describe("sk tutorial check first-world", () => {
	it("passes with a seated player and one accepted move", async () => {
		const fake = world([binding(PLAYER)], [evaluation()]);
		const { code, records, text } = await check(fake.open);
		expect(code).toBe(0);
		expect(records).toHaveLength(1);
		expect(records[0]).toMatchObject({ kind: "tutorial_check", tutorial: "first-world", pass: true });
		expect(verdicts(records[0]!)).toEqual({ seated_player: true, accepted_move: true });
		expect(fake.close).toHaveBeenCalledOnce();
		expect(text).not.toContain("secret");
	});

	it.each([
		["no binding", []],
		["only the author's own binding", [binding(AUTHOR)]],
		["a service-driven NPC", [binding(PLAYER, { provenance: tag("Service") })]],
		["a co-pilot", [binding(PLAYER, { role: "co-pilot" })]],
	])("fails both checks with %s", async (_name, bindings) => {
		const { code, records } = await check(world(bindings, [evaluation()]).open);
		expect(code).toBe(1);
		expect(records[0]).toMatchObject({ kind: "tutorial_check", pass: false });
		expect(verdicts(records[0]!)).toEqual({ seated_player: false, accepted_move: false });
	});

	it.each([
		["no evaluation", []],
		["a refused action", [evaluation({ status: tag("Failed") })]],
		["someone else steering the body", [evaluation({ acting_identity: OTHER })]],
		["a predicate evaluation only", [evaluation({ kind: tag("Predicate") })]],
	])("fails the move check with %s", async (_name, evaluations) => {
		const { code, records } = await check(world([binding(PLAYER)], evaluations).open);
		expect(code).toBe(1);
		expect(verdicts(records[0]!)).toEqual({ seated_player: true, accepted_move: false });
	});

	it("refuses an unknown tutorial without connecting, listing the known ids", async () => {
		const fake = world([], []);
		const { code, records } = await sk(["tutorial", "check", "nope", "author"], fake.open);
		expect(code).toBe(1);
		expect(records[0]).toMatchObject({ kind: "error", scope: "usage" });
		expect(records[0]!.message).toContain("first-world");
		expect(fake.open).not.toHaveBeenCalled();
	});

	it("takes the profile from --profile", async () => {
		const fake = world([binding(PLAYER)], [evaluation()]);
		expect((await sk(["--profile", "author", "tutorial", "check", "first-world"], fake.open)).code).toBe(0);
		expect(fake.open).toHaveBeenCalledWith(expect.objectContaining({ db: "workshop", operatorProfileName: "author" }));
	});

	it("reports a connection failure as an error, not a verdict", async () => {
		const open = vi.fn(async (): Promise<never> => { throw new OperationError("connection", "Cannot open the operator connection to the world."); });
		const { code, records } = await check(open);
		expect(code).toBe(1);
		expect(records).toEqual([expect.objectContaining({ kind: "error", scope: "infra" })]);
	});

	it("reports a failed read as an error and closes the connection", async () => {
		const fake = world([binding(PLAYER)], []);
		fake.query.mockRejectedValue(new Error("publisher SQL refused: HTTP 403"));
		const { code, records } = await check(fake.open);
		expect(code).toBe(1);
		expect(records).toEqual([expect.objectContaining({ kind: "error", scope: "infra" })]);
		expect(fake.close).toHaveBeenCalledOnce();
	});
});


describe("sk tutorial check first-place", () => {
	it.each([
		["one mark trace", [{ kind: "garden/mark" }], true],
		["no traces", [], false],
		["a trace of another kind", [{ kind: "garden/footprint" }], false],
	] as const)("checks the recipe end state with %s", async (_name, traces, pass) => {
		const close = vi.fn();
		const query = vi.fn(async (sql: string) => {
			if (sql === "SELECT kind FROM raw_trace") return [...traces];
			throw new Error(`unexpected query: ${sql}`);
		});
		const open = vi.fn(async () => ({ identity: AUTHOR, query, close }));
		const { code, records } = await sk(["tutorial", "check", "first-place", "author"], open);
		expect(code).toBe(pass ? 0 : 1);
		expect(records).toEqual([{ kind: "tutorial_check", tutorial: "first-place", pass,
			checks: [{ name: "mark_trace", pass, detail: expect.any(String) }] }]);
		expect(open).toHaveBeenCalledWith(expect.objectContaining({ operatorProfileName: "author" }));
		expect(close).toHaveBeenCalledOnce();
	});
});
