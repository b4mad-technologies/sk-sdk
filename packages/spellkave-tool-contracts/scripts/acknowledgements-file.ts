import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
	ACKNOWLEDGEMENTS_FORMAT,
	type AcknowledgementsFile,
	type BreakingChangeAcknowledgement,
	LEGACY_ACKNOWLEDGEMENTS_FORMAT,
} from "../src/contract-guard.ts";
import { readPackageFilesAtCommit } from "./git-baseline.ts";

export const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ACKNOWLEDGEMENTS_PATH = "src/tool-contracts.breaking-acknowledged.json";
const absolutePath = join(packageRoot, ACKNOWLEDGEMENTS_PATH);

function parse(text: string, origin: string): AcknowledgementsFile {
	const file = JSON.parse(text) as AcknowledgementsFile;
	if (file.format !== ACKNOWLEDGEMENTS_FORMAT && file.format !== LEGACY_ACKNOWLEDGEMENTS_FORMAT) {
		throw new Error(`${origin}: unknown acknowledgement format '${String(file.format)}'.`);
	}
	return file;
}

/** The working-tree acknowledgement sidecar; empty when the file does not exist. */
export function readAcknowledgements(): AcknowledgementsFile {
	if (!existsSync(absolutePath)) return { format: ACKNOWLEDGEMENTS_FORMAT, entries: [] };
	return parse(readFileSync(absolutePath, "utf8"), ACKNOWLEDGEMENTS_PATH);
}

/** The sidecar as committed at `commit`; empty when it did not exist there. */
export function readAcknowledgementsAtCommit(commit: string): AcknowledgementsFile {
	const text = readPackageFilesAtCommit(commit, packageRoot, [ACKNOWLEDGEMENTS_PATH]).get(ACKNOWLEDGEMENTS_PATH);
	if (text == null) return { format: ACKNOWLEDGEMENTS_FORMAT, entries: [] };
	return parse(text, `${commit}:${ACKNOWLEDGEMENTS_PATH}`);
}

export function writeAcknowledgements(entries: readonly BreakingChangeAcknowledgement[]): void {
	const file: AcknowledgementsFile = { format: ACKNOWLEDGEMENTS_FORMAT, entries };
	writeFileSync(absolutePath, `${JSON.stringify(file, null, "\t")}\n`);
}
