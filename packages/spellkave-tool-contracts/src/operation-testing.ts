import type { OperationHost } from "./operation.ts";
import { OperationError } from "./operation-errors.ts";

/** In-memory files/clock with explicit process and HTTP handlers; paths are opaque keys. */
export function createMemoryOperationHost(options: {
	readonly cwd?: string;
	readonly env?: OperationHost["env"];
	readonly files?: Readonly<Record<string, string>>;
	readonly effects?: Partial<Pick<OperationHost, "run" | "runInteractive" | "spawnDetached" | "kill" | "http" | "sleep">>;
} = {}): OperationHost & { readonly files: Map<string, string> } {
	const files = new Map(Object.entries(options.files ?? {}));
	let now = 0;
	const unsupported = (port: string): never => { throw new OperationError("configuration", `Supply a fake ${port} handler.`); };
	return {
		cwd: options.cwd ?? "/memory", env: options.env ?? {}, files,
		readFile: path => files.get(path) ?? null,
		exists: path => files.has(path),
		writeFile(path, contents, flags) {
			if (flags?.exclusive && files.has(path)) throw new OperationError("filesystem", "File exists.");
			files.set(path, contents);
		},
		rename(from, to) {
			const contents = files.get(from);
			if (contents === undefined) throw new OperationError("filesystem", "File absent.");
			files.set(to, contents); if (from !== to) files.delete(from);
		},
		remove: path => files.delete(path),
		mkdir() {}, // Directory layout and permission bits require adapter tests.
		now: () => now,
		async sleep(ms, signal) {
			if (signal.aborted) throw new OperationError("aborted", "Sleep aborted.", { cause: signal.reason });
			now += ms;
		},
		async run() { return unsupported("run"); },
		async spawnDetached() { return unsupported("spawnDetached"); },
		kill() { return unsupported("kill"); },
		async http() { return unsupported("http"); },
		...options.effects,
	};
}
