import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AuthoringPreparationPorts } from "./authoring-prepare.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const generator = fileURLToPath(new URL("../../../scripts/generate-authoring-corpus.ts", import.meta.url));
export const nodeAuthoringPreparation: AuthoringPreparationPorts = {
	available: () => existsSync(generator),
	generate: (signal, diagnostic) => new Promise<boolean>((resolve, reject) => {
		const child = spawn(process.execPath, [generator, "--prepare"], { cwd: root, signal, stdio: ["ignore", "pipe", "pipe"] });
		let failure: Error | undefined;
		for (const [stream, name] of [[child.stdout, "stdout"], [child.stderr, "stderr"]] as const) {
			stream.on("data", (chunk: Buffer) => diagnostic({ stream: name, message: chunk.toString("utf8").trimEnd() }));
		}
		// An abort/spawn error can precede close: always await the child's settlement.
		child.once("error", error => { failure = error; });
		child.once("close", code => { if (failure) reject(failure); else resolve(code === 0); });
	}),
};
