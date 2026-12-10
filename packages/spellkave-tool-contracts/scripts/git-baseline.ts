import { execFileSync } from "node:child_process";
import { relative, sep } from "node:path";
import { TextDecoder } from "node:util";
import {
	gitBatchInput,
	LEGACY_SNAPSHOT_PATH,
	parseGitBatch,
	readContractSnapshot,
	SNAPSHOT_INDEX_PATH,
} from "../src/snapshot-storage.ts";

function reader(packageRoot: string) {
	const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
	const prefix = relative(root, packageRoot).split(sep).join("/");
	return (ref: string, paths: readonly string[]) => {
		if (paths.length === 0) return new Map<string, string | null>();
		const specs = paths.map((path) => `${ref}:${prefix ? `${prefix}/` : ""}${path}`);
		const output = execFileSync("git", ["cat-file", "--batch"], {
			cwd: root,
			input: gitBatchInput(specs),
			maxBuffer: 64 * 1024 * 1024,
			stdio: ["pipe", "pipe", "pipe"],
		});
		const decoder = new TextDecoder("utf-8", { fatal: true });
		const files = parseGitBatch(specs, output, (bytes) => decoder.decode(bytes));
		return new Map(paths.map((path, index) => [path, files.get(specs[index] ?? "") ?? null]));
	};
}

/** Local early warning: choose the whole INDEX or HEAD tree, never mix fragments. */
export function readCommittedSnapshot(packageRoot: string) {
	const readMany = reader(packageRoot);
	const initial = readMany("", [LEGACY_SNAPSHOT_PATH, SNAPSHOT_INDEX_PATH]);
	if ([...initial.values()].every((value) => value === null)) {
		return readSnapshotAtCommit("HEAD", packageRoot);
	}
	return readContractSnapshot(
		(path) => initial.get(path) ?? null,
		(paths) => readMany("", paths),
	);
}

/** Authoritative baseline: every fragment comes from exactly the requested merge base. */
export function readSnapshotAtCommit(commit: string, packageRoot: string) {
	const readMany = reader(packageRoot);
	const initial = readMany(commit, [LEGACY_SNAPSHOT_PATH, SNAPSHOT_INDEX_PATH]);
	return readContractSnapshot(
		(path) => initial.get(path) ?? null,
		(paths) => readMany(commit, paths),
	);
}

/**
 * Throws unless `commit` names a commit in this repository. A mistyped or unfetched base must
 * fail loudly: a missing snapshot at a REAL commit means "nothing to break yet", but at an
 * unknown commit it would make every change pass unchecked.
 */
export function assertCommitExists(commit: string): void {
	try {
		execFileSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}^{commit}`], {
			stdio: ["ignore", "ignore", "ignore"],
		});
	} catch {
		throw new Error(`unknown commit '${commit}' (mistyped, or not fetched: CI needs fetch-depth: 0).`);
	}
}

/** Reads package-relative files (for example the acknowledgement sidecar) at one Git ref. */
export function readPackageFilesAtCommit(commit: string, packageRoot: string, paths: readonly string[]) {
	return reader(packageRoot)(commit, paths);
}

/** Reads schema artifacts relative to the repository root at one Git ref. */
export function readSchemaFilesAtCommit(commit: string, root: string, paths: readonly string[]) {
	return reader(root)(commit, paths);
}
