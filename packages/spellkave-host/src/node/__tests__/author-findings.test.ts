// The local AUTHOR findings port: one `gap_report` line per finding in the
// state directory's findings log, read back by the existing run-events reader.
// Offline: fresh temp state directories, no world, no network.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { aggregateRunTotals } from "@spellkave/agent-observability";
import { buildRunIndex, readRunEventsFile } from "@spellkave/agent-observability/node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	AUTHOR_FINDING_TEXT_LIMIT,
	AUTHOR_FINDINGS_MAX_BYTES,
	AUTHOR_FINDINGS_WHERE,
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
		const lines = 3 * Math.ceil(AUTHOR_FINDINGS_MAX_BYTES / statSync(path).size);
		for (let i = 0; i < lines; i += 1) record({ kind: "inexpressible", reason: long });
		expect(statSync(path).size).toBeLessThanOrEqual(AUTHOR_FINDINGS_MAX_BYTES);
		expect(statSync(`${path}.1`).size).toBeLessThanOrEqual(AUTHOR_FINDINGS_MAX_BYTES);
		expect(readdirSync(dirname(path)).sort()).toEqual(["agent-run-events.jsonl", "agent-run-events.jsonl.1"]);
		expect(readAuthorFindings({ env }).gap_reports).toBeGreaterThan(0);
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
