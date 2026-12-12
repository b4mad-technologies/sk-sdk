import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCliPaths } from "@spellkave/world-client/node";
import { cliEnvironment } from "./program-config.ts";
import { newerVersion, readUpdateCache, UPDATE_INTERVAL_MS, UPDATE_TIMEOUT_MS, withUpdateCacheLock } from "./update-check.ts";

/** Private source manifests identify development launchers, including built checkouts. */
export function installedCliVersion(source = fileURLToPath(new URL("../package.json", import.meta.url))): string | undefined {
	try {
		const pkg = JSON.parse(readFileSync(source, "utf8"));
		if (pkg.name === "@spellkave/cli" && pkg.private !== true && typeof pkg.version === "string") return pkg.version;
	} catch { /* Optional metadata. */ }
	return;
}

export function launchUpdateRefresh(path: string, registry: string): void {
	// Fetch sockets cannot keep the command alive. The child survives short commands,
	// has no output streams, and exits even if DNS or a response body stalls.
	const source = `import { refreshUpdateCache } from ${JSON.stringify(new URL(import.meta.url.endsWith(".ts") ? "./update-check.ts" : "./update-check.js", import.meta.url).href)};
setTimeout(() => process.exit(0), ${UPDATE_TIMEOUT_MS + 1000});
await refreshUpdateCache(${JSON.stringify(path)}, ${JSON.stringify(registry)});
process.exit(0);`;
	const child = spawn(process.execPath, ["--input-type=module", "--eval", source], { detached: true, stdio: "ignore", windowsHide: true });
	child.on("error", () => {});
	child.unref();
}

export interface UpdateNoticeOptions {
	format: string;
	stderrIsTTY?: boolean;
	err(line: string): void;
	env?: NodeJS.ProcessEnv;
	now?: () => number;
	version?: () => string | undefined;
	refresh?: (path: string, registry: string) => void;
}

/** Best-effort terminal advice; never changes command output records or exit status. */
export function showUpdateNotice(options: UpdateNoticeOptions): void {
	const env = options.env ?? process.env;
	if (env[cliEnvironment.noUpdateCheck.name] === "1" || env.CI !== undefined || !options.stderrIsTTY || ["json", "jsonl", "toon"].includes(options.format)) return;
	try {
		const version = (options.version ?? installedCliVersion)();
		if (!version) return;
		const path = join(resolveCliPaths({ env }).state, "cli-update.json");
		withUpdateCacheLock(path, () => {
			const now = (options.now ?? Date.now)();
			const cache = readUpdateCache(path);
			const next = cache ?? { lastCheck: now, latest: null };
			const notify = newerVersion(next.latest, version) && (next.lastNotice === undefined || now - next.lastNotice >= UPDATE_INTERVAL_MS);
			const refresh = !cache || now - cache.lastCheck >= UPDATE_INTERVAL_MS;
			if (!notify && !refresh) return;
			if (notify) next.lastNotice = now;
			if (refresh) next.lastCheck = now; // Failed attempts are also limited to once a day.
			writeFileSync(path, JSON.stringify(next));
			if (notify) options.err(`sk ${next.latest} is available (you have ${version}): update your project dependency or tool manager; or run npx @spellkave/cli@latest`);
			if (refresh) {
				const registry = env.npm_config_registry || env.NPM_CONFIG_REGISTRY || "https://registry.npmjs.org";
				(options.refresh ?? launchUpdateRefresh)(path, registry);
			}
		});
	} catch { /* A notice must never fail a command. */ }
}
