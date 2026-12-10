// Regenerates the committed contract snapshot from the live TypeBox
// schemas/descriptors and, when a breaking change against the PREVIOUS
// on-disk snapshot is found, optionally records an explicit acknowledgement.
//
// This is a local early warning against the index or HEAD. The SDK npm
// workflow uses check-contract-compat.ts against the PR merge base. Changes
// that already have a matching acknowledgement are reported but do not fail,
// so re-running after an acknowledged change exits 0 like the CI gate does.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
	acknowledgementEntry,
	captureSnapshot,
	computeBreakingChanges,
	formatBreakingChange,
	unacknowledgedBreakingChanges,
} from "../src/contract-guard.ts";
import { TOOL_CONTRACTS, TOOL_ROLE_ROSTERS } from "../src/metadata.ts";
import {
	contractSnapshotFiles,
	LEGACY_SNAPSHOT_PATH,
	SNAPSHOT_DIRECTORY,
} from "../src/snapshot-storage.ts";
import {
	ACKNOWLEDGEMENTS_PATH,
	packageRoot,
	readAcknowledgements,
	writeAcknowledgements,
} from "./acknowledgements-file.ts";
import { readCommittedSnapshot } from "./git-baseline.ts";
import { computeSharedSchemaChanges } from "./shared-schema-compat.ts";

const snapshotPath = join(packageRoot, SNAPSHOT_DIRECTORY);

function parseArgs(argv: readonly string[]): {
	acknowledgeBreaking: boolean;
	reason: string | null;
} {
	let acknowledgeBreaking = false;
	let reason: string | null = null;
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--acknowledge-breaking") {
			acknowledgeBreaking = true;
		} else if (arg === "--reason") {
			reason = argv[index + 1] ?? null;
			index += 1;
		} else if (arg?.startsWith("--reason=")) {
			reason = arg.slice("--reason=".length);
		}
	}
	return { acknowledgeBreaking, reason };
}

function main(): void {
	const { acknowledgeBreaking, reason } = parseArgs(process.argv.slice(2));
	if (acknowledgeBreaking && (reason === null || reason.trim().length === 0)) {
		console.error(
			'capture-contracts: --acknowledge-breaking requires --reason "<why this is safe>".',
		);
		process.exitCode = 1;
		return;
	}

	const liveSnapshot = captureSnapshot(TOOL_CONTRACTS, TOOL_ROLE_ROSTERS);
	const committedBaseline = readCommittedSnapshot(packageRoot);
	const breakingChanges = [
		...computeBreakingChanges(committedBaseline, liveSnapshot),
		...computeSharedSchemaChanges("HEAD"),
	];

	const files = contractSnapshotFiles(liveSnapshot);
	rmSync(snapshotPath, { recursive: true, force: true });
	for (const [path, content] of files) {
		const target = join(packageRoot, path);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content);
	}
	rmSync(join(packageRoot, LEGACY_SNAPSHOT_PATH), { force: true });
	console.log(
		`tool-contracts: captured ${liveSnapshot.tools.length} contracts to ${snapshotPath}.`,
	);

	if (breakingChanges.length === 0) {
		console.log("tool-contracts: no breaking changes against the committed baseline.");
		return;
	}

	const acknowledgements = readAcknowledgements();
	const unacknowledged = unacknowledgedBreakingChanges(breakingChanges, acknowledgements);
	const alreadyAcknowledged = breakingChanges.length - unacknowledged.length;
	if (alreadyAcknowledged > 0) {
		console.log(
			`tool-contracts: ${alreadyAcknowledged} breaking change(s) against the committed baseline ` +
				`are already acknowledged in ${ACKNOWLEDGEMENTS_PATH}.`,
		);
	}
	if (unacknowledged.length === 0) return;

	if (!acknowledgeBreaking) {
		console.error(
			`tool-contracts: ${unacknowledged.length} unacknowledged breaking change(s) against the committed baseline:`,
		);
		for (const change of unacknowledged) console.error(`  - ${formatBreakingChange(change)}`);
		console.error(
			'tool-contracts: re-run with --acknowledge-breaking --reason "<why this is safe>" ' +
				"to accept them explicitly, or revert the change. (This is a local early warning; " +
				"the SDK npm workflow is authoritative and " +
				"compares against the PR's merge base, not this working tree.)",
		);
		process.exitCode = 1;
		return;
	}

	const acknowledgedAt = new Date().toISOString();
	// biome-ignore lint/style/noNonNullAssertion: guarded above
	const newEntries = unacknowledged.map((change) => acknowledgementEntry(change, reason!, acknowledgedAt));
	writeAcknowledgements([...acknowledgements.entries, ...newEntries]);
	console.log(
		`tool-contracts: recorded ${newEntries.length} new breaking-change acknowledgement(s) to ${ACKNOWLEDGEMENTS_PATH}.`,
	);
}

main();
