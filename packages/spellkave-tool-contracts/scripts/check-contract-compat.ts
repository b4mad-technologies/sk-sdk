// AUTHORITATIVE compatibility gate for @spellkave/tool-contracts.
//
// Compares the LIVE contracts (current TypeBox schemas + descriptors) against
// the committed snapshot as it existed AT THE PR's MERGE-BASE COMMIT — never
// HEAD or the working tree. By the time a PR has regenerated its own
// snapshot, HEAD already holds the new value, so a HEAD/working-tree
// comparison would compare new against new and always pass; the merge base
// is the only state neither side of the diff can silently update.
//
// It fails on a breaking change without a matching acknowledgement, and on an
// acknowledgement the change set ADDS that matches no breaking change against
// the merge base (stale on arrival). Entries already present at the merge base
// are history from merged changes and the source of the migration reference;
// they are never stale. `--prune-stale` removes the stale entries.
//
// The SDK npm workflow supplies the base commit. For local checks, invoke
// `pnpm --filter @spellkave/tool-contracts run check-compat --base-commit <sha> [--prune-stale]`.
import {
	captureSnapshot,
	computeBreakingChanges,
	formatBreakingChange,
	staleAcknowledgements,
	unacknowledgedBreakingChanges,
	unmatchedAcknowledgements,
} from "../src/contract-guard.ts";
import { TOOL_CONTRACTS, TOOL_ROLE_ROSTERS } from "../src/metadata.ts";
import {
	ACKNOWLEDGEMENTS_PATH,
	packageRoot,
	readAcknowledgements,
	readAcknowledgementsAtCommit,
	writeAcknowledgements,
} from "./acknowledgements-file.ts";
import { assertCommitExists, readSnapshotAtCommit } from "./git-baseline.ts";
import { computeSharedSchemaChanges } from "./shared-schema-compat.ts";

const name = "check-contract-compat";

function parseArgs(argv: readonly string[]): { baseCommit: string; pruneStale: boolean } {
	const index = argv.indexOf("--base-commit");
	const value = index === -1 ? undefined : argv[index + 1];
	if (value === undefined || value.trim().length === 0 || value.startsWith("--")) {
		console.error(`${name}: --base-commit <sha> is required.`);
		process.exit(1);
	}
	return { baseCommit: value, pruneStale: argv.includes("--prune-stale") };
}

function main(): void {
	const { baseCommit, pruneStale } = parseArgs(process.argv.slice(2));
	try {
		assertCommitExists(baseCommit);
	} catch (error) {
		console.error(`${name}: ${(error as Error).message}`);
		process.exitCode = 1;
		return;
	}

	const previous = readSnapshotAtCommit(baseCommit, packageRoot);
	if (previous === null) {
		console.log(
			`${name}: commit ${baseCommit} has no contract snapshot yet — nothing to break.`,
		);
		return;
	}
	const current = captureSnapshot(TOOL_CONTRACTS, TOOL_ROLE_ROSTERS);
	const breakingChanges = [
		...computeBreakingChanges(previous, current),
		...computeSharedSchemaChanges(baseCommit),
	];

	let acknowledgements = readAcknowledgements();
	const stale = staleAcknowledgements(
		breakingChanges,
		acknowledgements,
		readAcknowledgementsAtCommit(baseCommit),
	);
	if (pruneStale && stale.length > 0) {
		const kept = acknowledgements.entries.filter((entry) => !stale.includes(entry));
		writeAcknowledgements(kept);
		acknowledgements = { ...acknowledgements, entries: kept };
		console.log(`${name}: pruned ${stale.length} stale acknowledgement(s) from ${ACKNOWLEDGEMENTS_PATH}.`);
	}
	const history = unmatchedAcknowledgements(breakingChanges, acknowledgements).length;

	const unacknowledged = unacknowledgedBreakingChanges(breakingChanges, acknowledgements);
	if (breakingChanges.length === 0) {
		console.log(`${name}: no breaking changes against merge base ${baseCommit}.`);
	} else if (unacknowledged.length === 0) {
		console.log(
			`${name}: ${breakingChanges.length} breaking change(s) against merge base ` +
				`${baseCommit}, all acknowledged in ${ACKNOWLEDGEMENTS_PATH}.`,
		);
	} else {
		console.error(
			`${name}: ${unacknowledged.length} unacknowledged breaking change(s) against ` +
				`merge base ${baseCommit}:`,
		);
		for (const change of unacknowledged) console.error(`  - ${formatBreakingChange(change)}`);
		console.error(
			`${name}: accept deliberately with \`pnpm --filter @spellkave/tool-contracts ` +
				'run capture-contracts -- --acknowledge-breaking --reason "<why this is safe>"`, commit ' +
				"the updated snapshot + acknowledgement together, or revert the change.",
		);
		process.exitCode = 2;
	}
	if (history > 0) {
		console.log(`${name}: ${history} acknowledgement(s) from merged changes kept as migration history.`);
	}

	if (!pruneStale && stale.length > 0) {
		console.error(
			`${name}: ${stale.length} acknowledgement(s) added since merge base ${baseCommit} match no ` +
				"breaking change against it:",
		);
		for (const entry of stale) console.error(`  - ${entry.tool}: ${entry.field}`);
		console.error(
			`${name}: remove them with \`pnpm --filter @spellkave/tool-contracts run check-compat ` +
				`--base-commit ${baseCommit} --prune-stale\` and commit the result.`,
		);
		process.exitCode = 2;
	}
}

main();
