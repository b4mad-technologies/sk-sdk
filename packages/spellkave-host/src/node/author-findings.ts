// Local record of AUTHOR findings (`spellkave_note_doc_gap`,
// `spellkave_declare_inexpressible`): one `gap_report` line per finding in an
// `agent-run-events/v1` JSONL log under the host's Spellkave state directory.
//
// Every host that binds the AUTHOR tools (CLI, session daemon, Pi caller, Pi
// local publisher) passes the recorder this module builds as the tools'
// `onFinding` port, so a finding lands in the same place on every surface.
//
// Deliberately LOCAL ONLY. The session daemon's run observer can project its
// events to an OTLP collector, so findings do not ride on it: a finding carries
// free text the caller wrote, and it stays on this machine. Nothing here talks
// to a network, an issue tracker, or the player feedback sink.
//
// Several processes (CLI calls, daemons, Pi sessions) may append to the same
// log. The shared JSONL file sink tracks size per process and drops a file it
// finds over its cap, which would lose findings here; this log is written by
// its own appender instead, which serialises size check, rotation and append
// under a lock directory and never deletes a generation it did not rotate out.
import {
	appendFileSync,
	closeSync,
	mkdirSync,
	openSync,
	readFileSync,
	readSync,
	renameSync,
	rmdirSync,
	rmSync,
	statSync,
} from "node:fs";
import { dirname, join } from "node:path";

import {
	AUTHOR_FINDINGS_STATE_WHERE,
	type AuthorFinding,
	type AuthorFindingReceipt,
	boundAuthorFinding,
} from "@spellkave/author-tools";
import {
	aggregateRunTotals,
	type AgentRunEvent,
	type AgentRunSink,
	createRunEmitter,
	parseRunEvents,
} from "@spellkave/agent-observability";
import { AGENT_RUN_EVENTS_FILENAME } from "@spellkave/agent-observability/node";
import { DECLARE_INEXPRESSIBLE_TOOL, NOTE_DOC_GAP_TOOL } from "@spellkave/tool-contracts";
import { resolveCliPaths } from "@spellkave/world-client/node";

/** The host surface that recorded a finding. The MCP daemon and CLI connected
 * mode both dispatch through the session daemon. */
export type AuthorFindingSurface = "cli" | "session-daemon" | "pi-caller" | "pi-local-publisher";

/** Directory under the Spellkave state directory that holds the findings log. */
export const AUTHOR_FINDINGS_DIR = "author-findings";
/** The live log rotates to `<file>.1` past this size: at most two generations. */
export const AUTHOR_FINDINGS_MAX_BYTES = 1024 * 1024;
/** Longest wait for another writer's lock before answering "not recorded". */
export const AUTHOR_FINDINGS_LOCK_WAIT_MS = 1000;
/** A lock older than this was left by a writer that died; it is cleared. */
export const AUTHOR_FINDINGS_LOCK_STALE_MS = 10_000;

/** `where` for the default log in the state directory. */
export const AUTHOR_FINDINGS_WHERE = AUTHOR_FINDINGS_STATE_WHERE;
/** `where` when the host was given an explicit log path. */
export const AUTHOR_FINDINGS_PATH_WHERE =
	"the findings log file this tool host is configured to use, on the machine running it; that machine's operator can read it";

const FAILED_DETAIL = "The host failed to write its findings log.";
const BUSY_DETAIL = "The host's findings log stayed locked by another writer; try again.";

/** `<state>/author-findings/agent-run-events.jsonl` for this environment. */
export function authorFindingsLogPath(env: NodeJS.ProcessEnv = process.env): string {
	return join(resolveCliPaths({ env }).state, AUTHOR_FINDINGS_DIR, AGENT_RUN_EVENTS_FILENAME);
}

/** Options of {@link createAuthorFindingRecorder}. */
export interface AuthorFindingRecorderOptions {
	surface: AuthorFindingSurface;
	/** Resolves the state directory. Defaults to `process.env`. */
	env?: NodeJS.ProcessEnv;
	/** Explicit log file, instead of the state-directory default. */
	path?: string;
	/** Injectable clock for tests. */
	now?: () => Date;
	/** Replaces the locked file appender (tests). */
	sink?: AgentRunSink;
	/** Rotation size; tests lower it. Defaults to {@link AUTHOR_FINDINGS_MAX_BYTES}. */
	maxBytes?: number;
	/** Lock wait; tests lower it. Defaults to {@link AUTHOR_FINDINGS_LOCK_WAIT_MS}. */
	lockWaitMs?: number;
}

class FindingsLogBusy extends Error {}

const pause = new Int32Array(new SharedArrayBuffer(4));
function sleepSync(ms: number): void {
	Atomics.wait(pause, 0, 0, ms);
}

/** Take `<path>.lock` (an atomic mkdir), waiting at most `waitMs`. */
function acquireLock(lock: string, waitMs: number): void {
	const deadline = Date.now() + waitMs;
	for (;;) {
		try {
			mkdirSync(lock, { mode: 0o700 });
			return;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		try {
			if (Date.now() - statSync(lock).mtimeMs > AUTHOR_FINDINGS_LOCK_STALE_MS) {
				rmSync(lock, { recursive: true, force: true });
				continue;
			}
		} catch {
			continue; // released between mkdir and stat
		}
		if (Date.now() >= deadline) throw new FindingsLogBusy();
		sleepSync(10);
	}
}

function endsWithNewline(path: string, size: number): boolean {
	const fd = openSync(path, "r");
	try {
		const byte = Buffer.alloc(1);
		readSync(fd, byte, 0, 1, size - 1);
		return byte[0] === 0x0a;
	} finally {
		closeSync(fd);
	}
}

/**
 * Append one line under the lock: rotate the live file to `.1` when the line
 * would take it past `maxBytes`, start on a fresh line when a previous write
 * left a partial tail, then append. Only rotation replaces `.1`; nothing is
 * deleted otherwise, whatever size another writer left the file at.
 */
export function appendFindingLine(
	path: string,
	line: string,
	options: { maxBytes?: number; lockWaitMs?: number } = {},
): void {
	const maxBytes = options.maxBytes ?? AUTHOR_FINDINGS_MAX_BYTES;
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const lock = `${path}.lock`;
	acquireLock(lock, options.lockWaitMs ?? AUTHOR_FINDINGS_LOCK_WAIT_MS);
	try {
		let size = 0;
		try {
			size = statSync(path).size;
		} catch {
			size = 0;
		}
		let text = line;
		if (size > 0 && size + Buffer.byteLength(text) > maxBytes) {
			renameSync(path, `${path}.1`);
		} else if (size > 0 && !endsWithNewline(path, size)) {
			// A short write left a partial line; keep it apart from this one.
			text = `\n${text}`;
		}
		appendFileSync(path, text, { mode: 0o600 });
	} finally {
		try {
			rmdirSync(lock);
		} catch {
			// A writer that judged the lock stale removed it; nothing to release.
		}
	}
}

/** The `gap_report` payload: the tool's own arguments, bounded, plus surface. */
function gapReportData(raw: AuthorFinding, surface: AuthorFindingSurface): Record<string, unknown> {
	const { truncated_fields, ...finding } = boundAuthorFinding(raw);
	const fields =
		finding.kind === "doc_gap"
			? { tool: NOTE_DOC_GAP_TOOL, finding_kind: finding.kind, doc: finding.doc, expected: finding.expected, actual: finding.actual }
			: { tool: DECLARE_INEXPRESSIBLE_TOOL, finding_kind: finding.kind, reason: finding.reason };
	return { surface, ...fields, ...(truncated_fields === undefined ? {} : { truncated_fields }) };
}

/**
 * The AUTHOR tools' `onFinding` port: appends one `gap_report` event per
 * finding to the local findings log and answers a receipt. A write failure
 * or a lock held past the wait answers `recorded: false`; this function never throws.
 */
export function createAuthorFindingRecorder(
	options: AuthorFindingRecorderOptions,
): (finding: AuthorFinding) => AuthorFindingReceipt {
	const now = options.now ?? (() => new Date());
	const runId = `author-findings-${options.surface}-${now().toISOString().replaceAll(":", "-").replaceAll(".", "-")}`;
	const where = options.path === undefined ? AUTHOR_FINDINGS_WHERE : AUTHOR_FINDINGS_PATH_WHERE;
	return (finding) => {
		let failure: unknown;
		try {
			const inner: AgentRunSink = options.sink ?? {
				write: (event) =>
					appendFindingLine(options.path ?? authorFindingsLogPath(options.env), `${JSON.stringify(event)}\n`, {
						...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
						...(options.lockWaitMs === undefined ? {} : { lockWaitMs: options.lockWaitMs }),
					}),
			};
			// The emitter swallows sink errors; this wrapper lets the receipt tell the truth.
			const sink: AgentRunSink = {
				write(event) {
					try {
						inner.write(event);
					} catch (error) {
						failure = error;
						throw error;
					}
				},
			};
			createRunEmitter(
				{
					run_id: runId,
					run_kind: "author_findings",
					actor_id: "author",
					role: "AUTHOR",
					// The host writes this row and cannot tell whether a model or a
					// person made the call; `service` marks a host-written row that
					// carries no actor decision. Not meaningful for findings.
					controller_kind: "service",
					driver: `sk-${options.surface}`,
					now,
				},
				[sink],
			).emit("gap_report", gapReportData(finding, options.surface));
		} catch (error) {
			failure = error;
		}
		if (failure === undefined) return { recorded: true, where };
		return { recorded: false, detail: failure instanceof FindingsLogBusy ? BUSY_DETAIL : FAILED_DETAIL };
	};
}

/** Recorded findings, oldest first, and the existing reader's count of them. */
export interface AuthorFindingsRead {
	findings: AgentRunEvent[];
	/** `aggregateRunTotals(...).gap_reports` over both generations. */
	gap_reports: number;
	/** Lines the tolerant reader skipped. */
	skipped: number;
}

/** Read the findings log: the rotated generation `.1` first, then the live file. */
export function readAuthorFindings(
	options: { env?: NodeJS.ProcessEnv; path?: string } = {},
): AuthorFindingsRead {
	const path = options.path ?? authorFindingsLogPath(options.env);
	let text = "";
	for (const file of [`${path}.1`, path]) {
		try {
			text += `${readFileSync(file, "utf8")}\n`;
		} catch {
			// A generation that does not exist yet holds no findings.
		}
	}
	const { events, skipped } = parseRunEvents(text);
	const findings = events.filter((event) => event.type === "gap_report");
	return { findings, gap_reports: aggregateRunTotals(events).gap_reports, skipped };
}
