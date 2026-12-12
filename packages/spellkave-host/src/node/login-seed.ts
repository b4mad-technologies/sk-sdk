/** Private seed input; bearer material never enters operation parameters or output. */
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { isOperationError, OperationError } from "@spellkave/tool-contracts/operation";

interface LoginSeed { issuer: string; client_id: string; refresh_token: string; resource?: string }
const MAX_SEED_BYTES = 1024 * 1024;
function stdinSeed(signal: AbortSignal): Promise<string> {
	if (process.stdin.isTTY) throw new OperationError("configuration", "Pipe private seed JSON to stdin when using --seed-file -.");
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = []; let size = 0;
		const finish = (error?: Error) => {
			clearTimeout(timer); process.stdin.pause(); process.stdin.removeListener("data", data); process.stdin.removeListener("end", end); process.stdin.removeListener("error", fail); signal.removeEventListener("abort", abort);
			error ? reject(error) : resolve(Buffer.concat(chunks).toString("utf8"));
		};
		const data = (chunk: Buffer | string) => { const bytes = Buffer.from(chunk); size += bytes.length; if (size > MAX_SEED_BYTES) finish(new Error("Seed too large")); else chunks.push(bytes); };
		const timer = setTimeout(() => finish(new OperationError("configuration", "Seed stdin timed out after 30 seconds; pipe a complete JSON seed and close stdin.")), 30_000);
		const end = () => finish(), fail = () => finish(new Error("Cannot read seed stdin")), abort = () => finish(new Error("Seed input cancelled"));
		process.stdin.on("data", data); process.stdin.once("end", end); process.stdin.once("error", fail); signal.addEventListener("abort", abort, { once: true });
		if (signal.aborted) abort(); else if (process.stdin.readableEnded) end(); else process.stdin.resume();
	});
}
/** Read a private file or stdin, with redacted input errors and POSIX permission checks. */
export async function readLoginSeed(path: string, signal: AbortSignal, destinations: string[]): Promise<LoginSeed> {
	try {
		let raw: string;
		if (path === "-") raw = await stdinSeed(signal);
		else {
			const source = realpathSync(path);
			if (destinations.some(destination => {
				let target: string;
				try { target = realpathSync(destination); }
				catch { try { target = resolve(realpathSync(dirname(destination)), basename(destination)); } catch { target = resolve(destination); } }
				return source === target || source.startsWith(`${target}.`);
			}))
				throw new OperationError("configuration", "Seed input must be separate from managed profile and credential files. Move it to a private seed file before importing.");
			const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
			try {
				const info = fstatSync(fd);
				if (!info.isFile()) throw new OperationError("configuration", "Seed path must be a regular file; FIFOs and devices are refused.");
				if (process.platform !== "win32" && (info.mode & 0o077) !== 0)
					throw new OperationError("configuration", "Seed file must be private. Run chmod 600 on the seed file, then retry.");
				if (!info.isFile() || info.size > MAX_SEED_BYTES) throw new Error("Invalid seed file");
				raw = readFileSync(fd, "utf8");
			} finally { closeSync(fd); }
		}
		signal.throwIfAborted();
		const seed = JSON.parse(raw);
		if (!seed || typeof seed !== "object" || Array.isArray(seed) || Object.keys(seed).some(key => !["issuer", "client_id", "refresh_token", "resource"].includes(key))) throw new Error();
		for (const key of ["issuer", "client_id", "refresh_token"]) if (typeof seed[key] !== "string" || !seed[key].trim()) throw new Error();
		if (seed.resource !== undefined && (typeof seed.resource !== "string" || !seed.resource.trim())) throw new Error();
		return seed;
	} catch (error) {
		if (isOperationError(error)) throw error;
		throw new OperationError("configuration", "Cannot read seed JSON. Supply issuer, client_id, refresh_token and optional resource in a private file or stdin.");
	}
}
