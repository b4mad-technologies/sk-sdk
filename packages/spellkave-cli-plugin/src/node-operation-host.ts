import { spawn } from "node:child_process";
import { OperationError, type OperationHost } from "@spellkave/tool-contracts/operation";
import { createNodeHost } from "./node-host.ts";

/** Node filesystem/clock ports with asynchronous, cancellable process execution. */
export function createNodeOperationHost(
	env: Readonly<Record<string, string | undefined>>,
	cwd: string,
): OperationHost {
	const host = createNodeHost(env, cwd);
	return {
		...host,
		writeFile(filePath, contents) {
			try {
				host.writeFile(filePath, contents);
			} catch (cause) {
				throw new OperationError("filesystem", `Cannot write ${filePath}.`, { cause });
			}
		},
		run(command, args, options) {
			return new Promise((resolve, reject) => {
				const child = spawn(command, [...args], {
					cwd: options.cwd ?? cwd,
					env: env as NodeJS.ProcessEnv,
					signal: options.signal,
					stdio: ["ignore", "pipe", "pipe"],
				});
				let stdout = "";
				let stderr = "";
				child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
				child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
				child.on("error", (cause) => reject(new OperationError(
					options.signal.aborted ? "aborted" : "process",
					`Cannot run ${command}.`, { cause },
				)));
				child.on("close", (status, signal) => {
					if (signal) {
						reject(new OperationError(
							options.signal.aborted ? "aborted" : "process",
							`Process terminated: ${signal}.`,
						));
					} else {
						resolve({ status: status ?? 1, stdout, stderr });
					}
				});
			});
		},
	};
}
