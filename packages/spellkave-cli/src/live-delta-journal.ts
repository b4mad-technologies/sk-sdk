// sk-jay0.7.171.1: every `sk --live apply_manifest_delta` leaves a record.
//
// The live patch loop (`sandbox/live-patch-loop/README.md`,
// `.agents/skills/sk-playtest/workflows/live-patch-local.md`) proves a
// content fix on a running node with a delta, and the delta is then the
// author's spec for the generator edit. Until now the DM copied the TOML by
// hand into `.local/live-deltas/`; a forgotten copy left the proof only in
// the node's memory. This module writes the applied TOML and one journal
// line per attempt, failures included (a drain-time `MF-APPLY-029` is still
// a record of what was tried).
//
// The journal holds private world detail (subject identities, role bindings,
// content), so it lives under the Spellkave state directory, one folder per
// world binding, with 0700 directories and 0600 files. It used to default to
// `.local/live-deltas` in the caller's cwd, where `git add -A` could commit it
// (sk-8jmm); the cwd is used only when SPELLKAVE_LIVE_DELTA_JOURNAL_DIR names it.
//
// Journal, not gate: nothing here judges a delta. The subset gate that turns
// an accepted delta into a regression spec is sk-jay0.7.171.2.

import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveCliPaths } from "@spellkave/world-client/node";

/** Default journal folder under the Spellkave state directory; one subfolder per world binding. */
export const LIVE_DELTA_JOURNAL_DIR = "live-deltas";
export const LIVE_DELTA_JOURNAL_FILE = "journal.jsonl";
/** `SPELLKAVE_LIVE_DELTA_JOURNAL=0` turns the journal off; any other value keeps it on. */
export const LIVE_DELTA_JOURNAL_ENABLED_ENV = "SPELLKAVE_LIVE_DELTA_JOURNAL";
/** `SPELLKAVE_LIVE_DELTA_JOURNAL_DIR=<dir>` relocates the journal; a relative value is resolved from the cwd. */
export const LIVE_DELTA_JOURNAL_DIR_ENV = "SPELLKAVE_LIVE_DELTA_JOURNAL_DIR";

export interface LiveDeltaJournalEntry {
	seq: number;
	at: string;
	url: string;
	db: string;
	source: "toml" | "scratch";
	ok: boolean;
	detail?: string;
	duration_ms: number;
	lines: number;
	sha256: string;
	path: string;
}

export interface RecordLiveDeltaInput {
	dir: string;
	toml: string;
	source: "toml" | "scratch";
	url: string;
	db: string;
	ok: boolean;
	detail?: string;
	durationMs: number;
	now?: Date;
	/**
	 * The directory is sk's own default folder, so it may be tightened to 0700.
	 * A directory named by SPELLKAVE_LIVE_DELTA_JOURNAL_DIR is left as it is;
	 * it may be the cwd or another shared folder.
	 */
	ownsDir?: boolean;
}

/** The world a live delta was applied to. */
export interface LiveDeltaBinding {
	readonly url: string;
	readonly db: string;
}

/** Folder name for one world binding: `<host>_<db>`, reduced to file-name-safe characters. */
export function liveDeltaJournalKey(binding: LiveDeltaBinding): string {
	let host: string;
	try {
		host = new URL(binding.url).host;
	} catch {
		host = binding.url;
	}
	return `${host}_${binding.db}`.replace(/[^A-Za-z0-9._-]/g, "-");
}

/** True when the journal goes to sk's default folder, not one the environment names. */
export function liveDeltaJournalDirIsDefault(env: NodeJS.ProcessEnv = process.env): boolean {
	const override = env[LIVE_DELTA_JOURNAL_DIR_ENV];
	return override === undefined || override.length === 0;
}

// Older CLIs wrote with the default umask; mode on create does not touch an
// existing path, so narrow a wider one. Only paths this run touches change.
function tighten(path: string, mode: number): void {
	if ((statSync(path).mode & 0o777 & ~mode) !== 0) chmodSync(path, mode);
}

/**
 * Resolve the journal directory, or `undefined` when the journal is off.
 * Default: `<state>/live-deltas/<host>_<db>`, where `<state>` is
 * `${XDG_STATE_HOME:-~/.local/state}/spellkave` (or `$SPELLKAVE_HOME/state`).
 */
export function resolveLiveDeltaJournalDir(
	binding: LiveDeltaBinding,
	env: NodeJS.ProcessEnv = process.env,
	cwd: string = process.cwd(),
): string | undefined {
	if (env[LIVE_DELTA_JOURNAL_ENABLED_ENV] === "0") return undefined;
	const override = env[LIVE_DELTA_JOURNAL_DIR_ENV];
	if (override !== undefined && override.length > 0) return resolve(cwd, override);
	return join(resolveCliPaths({ env }).state, LIVE_DELTA_JOURNAL_DIR, liveDeltaJournalKey(binding));
}

function nextSeq(dir: string): number {
	let max = 0;
	for (const name of readdirSync(dir)) {
		const match = /^(\d{3,})-.*\.toml$/.exec(name);
		if (match !== null) max = Math.max(max, Number(match[1]));
	}
	return max + 1;
}

/** Write `NNN-<utc>.toml` and append the journal line; returns the entry as written. */
export function recordLiveDelta(input: RecordLiveDeltaInput): LiveDeltaJournalEntry {
	mkdirSync(input.dir, { recursive: true, mode: 0o700 });
	if (input.ownsDir === true) tighten(input.dir, 0o700);
	const seq = nextSeq(input.dir);
	const now = input.now ?? new Date();
	const stamp = now.toISOString().replace(/[:.]/g, "-").replace(/Z$/, "z");
	const fileName = `${String(seq).padStart(3, "0")}-${stamp}.toml`;
	const path = join(input.dir, fileName);
	writeFileSync(path, input.toml.endsWith("\n") ? input.toml : `${input.toml}\n`, { encoding: "utf8", mode: 0o600 });
	const entry: LiveDeltaJournalEntry = {
		seq,
		at: now.toISOString(),
		url: input.url,
		db: input.db,
		source: input.source,
		ok: input.ok,
		...(input.detail === undefined ? {} : { detail: input.detail }),
		duration_ms: Math.max(0, Math.round(input.durationMs)),
		lines: input.toml.split("\n").filter((line) => line.length > 0).length,
		sha256: createHash("sha256").update(input.toml).digest("hex"),
		path,
	};
	tighten(path, 0o600);
	const journal = join(input.dir, LIVE_DELTA_JOURNAL_FILE);
	appendFileSync(journal, `${JSON.stringify(entry)}\n`, { encoding: "utf8", mode: 0o600 });
	tighten(journal, 0o600);
	return entry;
}
