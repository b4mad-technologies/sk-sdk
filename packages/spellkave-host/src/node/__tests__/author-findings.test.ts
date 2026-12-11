// The local AUTHOR findings port: one `gap_report` line per finding in the
// state directory's findings log, read back by the existing run-events reader.
// Offline: fresh temp state directories, no world, no network.
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { aggregateRunTotals } from "@spellkave/agent-observability";
import { buildRunIndex, readRunEventsFile } from "@spellkave/agent-observability/node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTHOR_FINDING_TEXT_LIMIT } from "@spellkave/author-tools";

import {
	AUTHOR_FINDINGS_PATH_WHERE,
	AUTHOR_FINDINGS_WHERE,
	appendFindingLine,
	authorFindingsLogPath,
	createAuthorFindingRecorder,
	readAuthorFindings,
} from "../author-findings.ts";

let home: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "sk-findings-"));
	env = {
		SPELLKAVE_HOME: join(home, "sk"),
		XDG_CONFIG_HOME: join(home, "config"),
		XDG_STATE_HOME: join(home, "state"),
	};
});
afterEach(() => {
	vi.restoreAllMocks();
	rmSync(home, { recursive: true, force: true });
});

describe("createAuthorFindingRecorder", () => {
	it("writes one gap_report per finding into the state directory and the existing reader counts them", () => {
		const record = createAuthorFindingRecorder({ surface: "cli", env, now: () => new Date("2026-12-11T00:00:00.000Z") });

		expect(record({ kind: "doc_gap", doc: "dsl-grammar", expected: "a decay verb", actual: "MF-VAL-001" }))
			.toEqual({ recorded: true, where: AUTHOR_FINDINGS_WHERE });
		expect(record({ kind: "inexpressible", reason: "no row kind" })).toMatchObject({ recorded: true });

		const path = authorFindingsLogPath(env);
		expect(path).toBe(join(home, "sk", "state", "author-findings", "agent-run-events.jsonl"));
		const { events, skipped } = readRunEventsFile(path);
		expect(skipped).toBe(0);
		expect(events.map((event) => event.type)).toEqual(["gap_report", "gap_report"]);
		expect(events[0]).toMatchObject({
			v: "agent-run-events/v1",
			role: "AUTHOR",
			controller_kind: "service",
			ts: "2026-12-11T00:00:00.000Z",
			data: { surface: "cli", tool: "spellkave_note_doc_gap", finding_kind: "doc_gap",
				doc: "dsl-grammar", expected: "a decay verb", actual: "MF-VAL-001" },
		});
		expect(events[1]?.data).toEqual({ surface: "cli", tool: "spellkave_declare_inexpressible",
			finding_kind: "inexpressible", reason: "no row kind" });
		expect(aggregateRunTotals(events).gap_reports).toBe(2);
		expect(buildRunIndex(dirname(path)).map((entry) => entry.totals.gap_reports)).toEqual([2]);
		expect(readAuthorFindings({ env })).toMatchObject({ gap_reports: 2, skipped: 0 });
		expect(statSync(path).mode & 0o777).toBe(0o600);
	});

	it("appends findings from every surface to the same log", () => {
		for (const surface of ["cli", "session-daemon", "pi-caller", "pi-local-publisher"] as const)
			createAuthorFindingRecorder({ surface, env })({ kind: "inexpressible", reason: surface });
		const read = readAuthorFindings({ env });
		expect(read.gap_reports).toBe(4);
		expect(read.findings.map((event) => event.data.surface))
			.toEqual(["cli", "session-daemon", "pi-caller", "pi-local-publisher"]);
	});

	it("bounds each stored text field and the log size", () => {
		const record = createAuthorFindingRecorder({ surface: "pi-caller", env });
		const long = "x".repeat(AUTHOR_FINDING_TEXT_LIMIT + 500);
		record({ kind: "doc_gap", doc: "d".repeat(1000), expected: long, actual: "short" });
		const [event] = readAuthorFindings({ env }).findings;
		expect(event?.data).toMatchObject({ doc: "d".repeat(200), actual: "short", truncated_fields: ["doc", "expected"] });
		expect((event?.data.expected as string).length).toBe(AUTHOR_FINDING_TEXT_LIMIT);

		// A full log rotates to `.1`, replacing the older generation: at most two files.
		const path = authorFindingsLogPath(env);
		const maxBytes = 64 * 1024;
		const small = createAuthorFindingRecorder({ surface: "pi-caller", env, maxBytes });
		for (let i = 0; i < 100; i += 1) small({ kind: "inexpressible", reason: long });
		expect(statSync(path).size).toBeLessThanOrEqual(maxBytes);
		expect(statSync(`${path}.1`).size).toBeLessThanOrEqual(maxBytes);
		expect(readdirSync(dirname(path)).sort()).toEqual(["agent-run-events.jsonl", "agent-run-events.jsonl.1"]);
		expect(readAuthorFindings({ env })).toMatchObject({ skipped: 0 });
	});

	it("cuts a huge argument without expanding it and keeps whole code points", () => {
		const record = createAuthorFindingRecorder({ surface: "cli", env });
		record({ kind: "inexpressible", reason: "\u{1F600}".repeat(AUTHOR_FINDING_TEXT_LIMIT + 1) });
		const reason = readAuthorFindings({ env }).findings[0]?.data.reason as string;
		expect([...reason]).toHaveLength(AUTHOR_FINDING_TEXT_LIMIT);
		expect(reason).toBe("\u{1F600}".repeat(AUTHOR_FINDING_TEXT_LIMIT));
	});

	it("keeps newlines and control characters inside one JSONL line", () => {
		const record = createAuthorFindingRecorder({ surface: "cli", env });
		const reason = "line one\nline two\r\n\u0000\u001b[31m\u2028end";
		record({ kind: "inexpressible", reason });
		record({ kind: "doc_gap", doc: "a\nb", expected: "\t", actual: "\n" });
		const text = readFileSync(authorFindingsLogPath(env), "utf8");
		expect(text.split("\n").filter((line) => line !== "")).toHaveLength(2);
		const read = readAuthorFindings({ env });
		expect(read).toMatchObject({ gap_reports: 2, skipped: 0 });
		expect(read.findings[0]?.data.reason).toBe(reason);
	});

	it("rotates a file another writer left over the cap instead of deleting it", () => {
		const path = authorFindingsLogPath(env);
		mkdirSync(dirname(path), { recursive: true });
		const old = createAuthorFindingRecorder({ surface: "cli", path: join(home, "seed.jsonl") });
		old({ kind: "inexpressible", reason: "kept" });
		const seed = readFileSync(join(home, "seed.jsonl"), "utf8");
		writeFileSync(path, seed.repeat(Math.ceil(4096 / seed.length) + 1));
		expect(statSync(path).size).toBeGreaterThan(4096);
		const before = readFileSync(path, "utf8");

		createAuthorFindingRecorder({ surface: "cli", env, maxBytes: 4096 })({ kind: "inexpressible", reason: "new" });
		expect(readFileSync(`${path}.1`, "utf8")).toBe(before);
		expect(readAuthorFindings({ env }).findings.at(-1)?.data.reason).toBe("new");
	});

	it("starts a fresh line after a partial tail, so the next finding is read", () => {
		const record = createAuthorFindingRecorder({ surface: "cli", env });
		record({ kind: "inexpressible", reason: "first" });
		// A short write (disk full) left half a line behind.
		appendFileSync(authorFindingsLogPath(env), '{"v":"agent-run-events/v1","run_id":"x","ty');
		expect(record({ kind: "inexpressible", reason: "after" })).toMatchObject({ recorded: true });
		const read = readAuthorFindings({ env });
		expect(read.findings.map((event) => event.data.reason)).toEqual(["first", "after"]);
		expect(read.skipped).toBe(1);
	});

	it("waits for another writer's lock and answers not recorded when it is held too long", () => {
		const path = authorFindingsLogPath(env);
		mkdirSync(`${path}.lock`, { recursive: true });
		const record = createAuthorFindingRecorder({ surface: "cli", env, lockWaitMs: 30 });
		expect(record({ kind: "inexpressible", reason: "r" })).toEqual({
			recorded: false, detail: "The host's findings log stayed locked by another writer; try again.",
		});
		rmSync(`${path}.lock`, { recursive: true });
		expect(record({ kind: "inexpressible", reason: "r" })).toMatchObject({ recorded: true });
		expect(readdirSync(dirname(path))).not.toContain("agent-run-events.jsonl.lock");
	});

	it("serialises writers in separate processes: no lost, glued or deleted lines", async () => {
		const path = join(home, "shared", "log.jsonl");
		// The children wait long for the lock: on a busy CI runner four processes can
		// queue for more than the default second, and this test is about the lock
		// holding, not about the wait running out.
		// Children load the TypeScript module through the tsx loader, resolved from
		// this package, as map-project.ts does for its source-mode workers.
		const cwd = new URL("../../../", import.meta.url).pathname;
		const module = new URL("../author-findings.ts", import.meta.url).pathname;
		const child = join(home, "writer.ts");
		writeFileSync(child, [
			`import { appendFindingLine } from ${JSON.stringify(module)};`,
			"const [path, id, max] = process.argv.slice(2);",
			"for (let i = 0; i < 40; i += 1)",
			"  appendFindingLine(path!, JSON.stringify({ id, i, pad: 'x'.repeat(200) }) + '\\n', { maxBytes: Number(max), lockWaitMs: 20_000 });",
		].join("\n"));
		const run = (id: string, max: number) => new Promise<void>((resolve, reject) =>
			execFile(process.execPath, ["--import", "tsx", child, path, id, String(max)], { cwd }, (error) => (error ? reject(error) : resolve())));
		const lines = (file: string) => readFileSync(file, "utf8").split("\n").filter((line) => line !== "");

		// No rotation: every line of every writer is there, whole.
		await Promise.all(["a", "b", "c", "d"].map((id) => run(id, 1 << 30)));
		expect(lines(path)).toHaveLength(160);
		for (const line of lines(path)) expect(() => JSON.parse(line)).not.toThrow();
		expect(readdirSync(dirname(path))).toEqual(["log.jsonl"]);

		// Constant rotation: no writer fails on a vanished file, both generations stay
		// within the cap and hold only whole lines.
		rmSync(path);
		await Promise.all(["a", "b", "c", "d"].map((id) => run(id, 4096)));
		for (const file of [path, `${path}.1`]) {
			expect(statSync(file).size).toBeLessThanOrEqual(4096);
			for (const line of lines(file)) expect(() => JSON.parse(line)).not.toThrow();
		}
		expect(readdirSync(dirname(path)).sort()).toEqual(["log.jsonl", "log.jsonl.1"]);
	}, 30_000);

	it("names an explicit log path without claiming the state directory", () => {
		const record = createAuthorFindingRecorder({ surface: "cli", path: join(home, "custom.jsonl") });
		expect(record({ kind: "inexpressible", reason: "r" })).toEqual({ recorded: true, where: AUTHOR_FINDINGS_PATH_WHERE });
	});

	it("answers not recorded, and never throws, when the log cannot be written", () => {
		const path = authorFindingsLogPath(env);
		// A directory where the log file should be makes every append fail.
		mkdirSync(path, { recursive: true });
		const record = createAuthorFindingRecorder({ surface: "session-daemon", env });
		expect(record({ kind: "inexpressible", reason: "r" }))
			.toEqual({ recorded: false, detail: "The host failed to write its findings log." });

		// A file where a parent directory should be: the directory cannot be made.
		const blocked = join(home, "blocked");
		writeFileSync(blocked, "");
		expect(createAuthorFindingRecorder({ surface: "cli", path: join(blocked, "x", "log.jsonl") })({
			kind: "inexpressible", reason: "r",
		})).toMatchObject({ recorded: false });
	});

	it("stays local: no fetch even when the run-event projection to a collector is configured", () => {
		const fetch = vi.spyOn(globalThis, "fetch");
		const record = createAuthorFindingRecorder({
			surface: "session-daemon",
			env: { ...env, SPELLKAVE_RUN_EVENTS: "jsonl+otlp", SPELLKAVE_AGENT_OBS_OTLP_ENDPOINT: "http://collector.invalid/v1/logs" },
		});
		expect(record({ kind: "doc_gap", doc: "d", expected: "e", actual: "a" })).toMatchObject({ recorded: true });
		expect(fetch).not.toHaveBeenCalled();
		expect(readFileSync(authorFindingsLogPath(env), "utf8")).not.toContain("collector.invalid");
	});
});
