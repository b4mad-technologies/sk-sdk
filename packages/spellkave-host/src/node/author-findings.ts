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
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { AuthorFinding, AuthorFindingReceipt } from "@spellkave/author-tools";
import {
	aggregateRunTotals,
	type AgentRunEvent,
	type AgentRunSink,
	createRunEmitter,
	parseRunEvents,
} from "@spellkave/agent-observability";
import { AGENT_RUN_EVENTS_FILENAME, createJsonlFileSink } from "@spellkave/agent-observability/node";
import { DECLARE_INEXPRESSIBLE_TOOL, NOTE_DOC_GAP_TOOL } from "@spellkave/tool-contracts";
import { resolveCliPaths } from "@spellkave/world-client/node";

/** The host surface that recorded a finding. The MCP daemon and CLI connected
 * mode both dispatch through the session daemon. */
export type AuthorFindingSurface = "cli" | "session-daemon" | "pi-caller" | "pi-local-publisher";

/** Directory under the Spellkave state directory that holds the findings log. */
export const AUTHOR_FINDINGS_DIR = "author-findings";
/** Longest stored text field, in characters; longer text is cut and flagged. */
export const AUTHOR_FINDING_TEXT_LIMIT = 2000;
/** Longest stored doc id, in characters. */
export const AUTHOR_FINDING_DOC_LIMIT = 200;
/** The live log rotates to `<file>.1` past this size: at most two generations. */
export const AUTHOR_FINDINGS_MAX_BYTES = 1024 * 1024;

/** What a finding tool answers as `where`; true on every surface. */
export const AUTHOR_FINDINGS_WHERE =
	"the author-findings event log in the Spellkave state directory of the machine running this tool host";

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
	/** Replaces the JSONL file sink (tests). */
	sink?: AgentRunSink;
}

function bounded(text: string, limit: number, cut: string[], field: string): string {
	const chars = Array.from(text);
	if (chars.length <= limit) return text;
	cut.push(field);
	return chars.slice(0, limit).join("");
}

/** The `gap_report` payload: the tool's own arguments, bounded, plus surface. */
function gapReportData(finding: AuthorFinding, surface: AuthorFindingSurface): Record<string, unknown> {
	const cut: string[] = [];
	const fields =
		finding.kind === "doc_gap"
			? {
					tool: NOTE_DOC_GAP_TOOL,
					finding_kind: finding.kind,
					doc: bounded(String(finding.doc), AUTHOR_FINDING_DOC_LIMIT, cut, "doc"),
					expected: bounded(String(finding.expected), AUTHOR_FINDING_TEXT_LIMIT, cut, "expected"),
					actual: bounded(String(finding.actual), AUTHOR_FINDING_TEXT_LIMIT, cut, "actual"),
				}
			: {
					tool: DECLARE_INEXPRESSIBLE_TOOL,
					finding_kind: finding.kind,
					reason: bounded(String(finding.reason), AUTHOR_FINDING_TEXT_LIMIT, cut, "reason"),
				};
	return { surface, ...fields, ...(cut.length === 0 ? {} : { truncated_fields: cut }) };
}

/**
 * The AUTHOR tools' `onFinding` port: appends one `gap_report` event per
 * finding to the local findings log and answers a receipt. A write failure
 * answers `recorded: false`; this function never throws.
 */
export function createAuthorFindingRecorder(
	options: AuthorFindingRecorderOptions,
): (finding: AuthorFinding) => AuthorFindingReceipt {
	const now = options.now ?? (() => new Date());
	const runId = `author-findings-${options.surface}-${now().toISOString().replaceAll(":", "-").replaceAll(".", "-")}`;
	return (finding) => {
		let failed = false;
		try {
			// A fresh file sink per finding re-reads the file size, so rotation
			// stays bounded when several hosts append to the same log.
			const inner =
				options.sink ??
				createJsonlFileSink(options.path ?? authorFindingsLogPath(options.env), {
					maxBytes: AUTHOR_FINDINGS_MAX_BYTES,
				});
			// The emitter swallows sink errors; this wrapper lets the receipt tell the truth.
			const sink: AgentRunSink = {
				write(event) {
					try {
						inner.write(event);
					} catch (error) {
						failed = true;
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
					// The caller behind a host is not known here; the session daemon
					// labels its own runs the same way.
					controller_kind: "human",
					driver: `sk-${options.surface}`,
					now,
				},
				[sink],
			).emit("gap_report", gapReportData(finding, options.surface));
		} catch {
			failed = true;
		}
		return failed
			? { recorded: false, detail: "The host failed to write its findings log." }
			: { recorded: true, where: AUTHOR_FINDINGS_WHERE };
	};
}

/** Recorded findings, oldest first, and the existing reader's count of them. */
export interface AuthorFindingsRead {
	findings: AgentRunEvent[];
	/** `aggregateRunTotals(...).gap_reports` over the log. */
	gap_reports: number;
	/** Lines the tolerant reader skipped. */
	skipped: number;
}

/** Read the findings log (the rotated generation first, then the live file). */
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
