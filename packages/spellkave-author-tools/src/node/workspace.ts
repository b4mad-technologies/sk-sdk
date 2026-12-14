import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { AuthorWorkspace } from "../authoring.ts";
import { withWorkspaceMutex, WorkspaceLockError, WORKSPACE_LOCK_TIMEOUT_MS } from "../workspace-write-lock.ts";
import { writeFileAtomically } from "./atomic-write.ts";

const STALE_GATE_MS = 60_000;
const STALE_MS = 24 * 60 * 60 * 1_000;
const mutexes = new Map<string, { key: object; users: number }>();
interface Holder { pid: number; hostname: string; timestamp: number; token: string }
function missing(error: unknown): boolean { return (error as NodeJS.ErrnoException).code === "ENOENT"; }
function stale(lock: string): boolean {
	try {
		const age = Date.now() - statSync(lock).mtimeMs;
		let holder: Holder;
		try { holder = JSON.parse(readFileSync(lock, "utf8")) as Holder; }
		catch { return age > STALE_MS; } // A writer may still be filling its new lock file.
		if (holder.hostname === hostname() && Number.isSafeInteger(holder.pid) && holder.pid > 0) {
			try { process.kill(holder.pid, 0); }
			catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return true; }
		}
		return age > STALE_MS;
	} catch (error) { if (missing(error)) return false; throw error; }
}
function create(lock: string, holder: Holder): boolean {
	let fd: number;
	try { fd = openSync(lock, "wx", 0o600); }
	catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") return false; throw error; }
	try { writeFileSync(fd, JSON.stringify(holder)); }
	catch (error) { unlinkSync(lock); throw error; }
	finally { closeSync(fd); }
	return true;
}
function owns(lock: string, holder: Holder): boolean {
	try { return (JSON.parse(readFileSync(lock, "utf8")) as Holder).token === holder.token; }
	catch (error) { if (missing(error)) return false; throw error; }
}

/** All creation, reclamation and release use this short synchronous exclusion gate. */
function modifyLock<T>(lock: string, holder: Holder, modify: () => T): { value: T } | undefined {
	const gate = `${lock}.reclaim`;
	if (!create(gate, holder)) {
		try {
			if (Date.now() - statSync(gate).mtimeMs <= STALE_GATE_MS) return undefined;
			// Gates normally span milliseconds. Recover a crashed holder after 60s.
			// Accepted tiny theoretical race: an extremely delayed reclaimer can unlink
			// a successor's gate between this mtime check and unlink. Prefer bounded
			// automatic crash recovery to a permanently abandoned gate.
			unlinkSync(gate);
			process.emitWarning(`Cleared stale scratch workspace gate '${gate}' (older than 60 seconds).`, { code: "SK_STALE_WORKSPACE_GATE" });
		} catch (error) { if (!missing(error)) throw error; }
		if (!create(gate, holder)) return undefined;
	}
	try { return { value: modify() }; }
	finally { if (owns(gate, holder)) unlinkSync(gate); }
}

function contention(lock: string): WorkspaceLockError {
	const gate = `${lock}.reclaim`;
	return existsSync(gate) ? new WorkspaceLockError(gate, true) : new WorkspaceLockError(lock);
}

// The persistence port is synchronous. Keep ownership verification and atomic replacement
// under the same gate so even an expired owner cannot commit after a stale takeover.
function commitUnderLock(lock: string, holder: Holder, commit: () => void, timeoutMs: number): void {
	const deadline = Date.now() + timeoutMs;
	const wait = new Int32Array(new SharedArrayBuffer(4));
	while (!modifyLock(lock, holder, () => {
		if (!owns(lock, holder)) throw new WorkspaceLockError(lock);
		commit();
	})) {
		if (Date.now() >= deadline) throw contention(lock);
		Atomics.wait(wait, 0, 0, 5);
	}
}

/** A Node scratch store shared by every transport; reads happen inside the tool's transaction. */
export function createFileAuthorWorkspace(dir: string, options: { timeoutMs?: number } = {}): AuthorWorkspace {
	const requested = resolve(join(dir, "manifest.toml"));
	let active: { lock: string; holder: Holder } | undefined;
	return {
		filePath: () => requested,
		readToml() {
			try { return readFileSync(requested, "utf8"); }
			catch (error) { if (missing(error)) return null; throw error; }
		},
		writeToml(toml) {
			const persist = () => {
				mkdirSync(dirname(requested), { recursive: true });
				writeFileAtomically(requested, toml);
			};
			if (active) commitUnderLock(active.lock, active.holder, persist, options.timeoutMs ?? WORKSPACE_LOCK_TIMEOUT_MS);
			else persist();
			return dir;
		},
		async withWriteLock(write) {
			mkdirSync(dirname(requested), { recursive: true });
			// Canonicalize aliases, including separate workspace objects in the same host.
			const path = existsSync(requested) ? realpathSync(requested) : join(realpathSync(dirname(requested)), "manifest.toml");
			const lock = `${path}.lock`;
			const timeoutMs = options.timeoutMs ?? WORKSPACE_LOCK_TIMEOUT_MS;
			const deadline = Date.now() + timeoutMs;
			const mutex = mutexes.get(path) ?? { key: {}, users: 0 };
			mutex.users++;
			mutexes.set(path, mutex);
			try {
				return await withWorkspaceMutex(mutex.key, lock, async () => {
					const holder: Holder = { pid: process.pid, hostname: hostname(), timestamp: Date.now(), token: randomUUID() };
					while (!modifyLock(lock, holder, () => {
						if (stale(lock)) {
							try { unlinkSync(lock); } catch (error) { if (!missing(error)) throw error; }
						}
						return create(lock, holder);
					})?.value) {
						if (Date.now() >= deadline) throw contention(lock);
						await delay(Math.min(25, Math.max(1, deadline - Date.now())));
					}
					active = { lock, holder };
					try { return await write(); }
					finally {
						active = undefined;
						const releaseDeadline = Date.now() + timeoutMs;
						while (!modifyLock(lock, holder, () => { if (owns(lock, holder)) unlinkSync(lock); })) {
							if (Date.now() >= releaseDeadline) throw new Error(`Could not release scratch workspace lock '${lock}': another writer holds the gate '${lock}.reclaim'. It is safe to delete this gate file if no sk writer is running. The operation may already have written.`);
							await delay(25);
						}
					}
				}, Math.max(0, deadline - Date.now()));
			} catch (error) {
				if (error instanceof WorkspaceLockError) throw contention(lock);
				throw error;
			} finally {
				mutex.users--;
				if (mutex.users === 0) mutexes.delete(path);
			}
		},
	};
}
