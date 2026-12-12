import { mkdirSync, readFileSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const UPDATE_TIMEOUT_MS = 2000;

export interface UpdateCache {
	lastCheck: number;
	latest: string | null;
	lastNotice?: number;
}

// Only stable npm releases are advertised. Build metadata does not affect precedence.
export function stableVersion(value: unknown): number[] | undefined {
	if (typeof value !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(\+[\w.-]+)?$/.test(value)) return;
	const parts = value.split("+")[0]!.split(".").map(Number);
	return parts.every(Number.isSafeInteger) ? parts : undefined;
}

export function newerVersion(latest: unknown, current: unknown): boolean {
	const a = stableVersion(latest), b = stableVersion(current);
	if (!a || !b) return false;
	for (let i = 0; i < 3; i++) {
		if (a[i] !== b[i]) return a[i]! > b[i]!;
	}
	return false;
}

export function readUpdateCache(path: string): UpdateCache | undefined {
	try {
		const value = JSON.parse(readFileSync(path, "utf8"));
		if (!Number.isFinite(value.lastCheck) || value.lastCheck < 0) return;
		return {
			lastCheck: value.lastCheck,
			latest: stableVersion(value.latest) ? value.latest : null,
			...(Number.isFinite(value.lastNotice) ? { lastNotice: value.lastNotice } : {}),
		};
	} catch { return; }
}

/** Serialize brief cache changes across simultaneous commands without waiting. */
export function withUpdateCacheLock(path: string, action: () => void): void {
	const lock = `${path}.lock`;
	mkdirSync(dirname(path), { recursive: true });
	try {
		// Recover a lock left by a terminated command. No lock spans network I/O.
		if (Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock);
	} catch { /* No stale lock. */ }
	try { mkdirSync(lock); } catch { return; }
	try { action(); } finally { rmdirSync(lock); }
}

/** Runs only in the detached refresh process; tests inject an offline fetch. */
export async function refreshUpdateCache(path: string, registry: string, fetcher: typeof fetch = fetch): Promise<void> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), UPDATE_TIMEOUT_MS);
	try {
		const response = await fetcher(`${registry.replace(/\/$/, "")}/@spellkave%2fcli/latest`, { signal: controller.signal });
		if (!response.ok) return;
		const body = await response.json() as { version?: unknown };
		if (!stableVersion(body.version)) return;
		withUpdateCacheLock(path, () => {
			const cache = readUpdateCache(path);
			if (cache) writeFileSync(path, JSON.stringify({ ...cache, latest: body.version }));
		});
	} catch { /* Offline, timeout, malformed registry response or unwritable cache: silent. */ }
	finally { clearTimeout(timer); }
}
