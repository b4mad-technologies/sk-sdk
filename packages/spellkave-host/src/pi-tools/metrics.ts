import { appendFileSync, fchmodSync, fstatSync, openSync, closeSync, constants } from "node:fs";

/** Content-free input/result envelope sizes for one local tool invocation. */
export interface PiToolMeasurement {
	format: "spellkave-pi-size/v1";
	call: number;
	tool: string;
	input: { characters: number; estimatedTokens: number };
	result: { characters: number; estimatedTokens: number };
	failed: boolean;
}

/** Explicit local-only JSONL sink. Counts only; never logs content or credentials. */
export function createLocalPiMetricsSink(path: string): (row: PiToolMeasurement) => void {
	const write = (line: string) => {
		const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
		try {
			if (!fstatSync(fd).isFile()) throw new Error("Metrics path must be a regular file");
			fchmodSync(fd, 0o600);
			appendFileSync(fd, line);
		} finally { closeSync(fd); }
	};
	write("");
	return row => write(`${JSON.stringify(row)}\n`);
}
