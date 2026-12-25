import { loginProfileStatus } from "@spellkave/host/node";
import { existsSync } from "node:fs";
import { checkedProfileFile } from "@spellkave/world-client";
import { listProfileNames, loadProfileFromDisk, readCurrentContext, resolveCliPaths, writeCurrentContext } from "@spellkave/world-client/node";
import { configRows, setConfigValue, unsetConfigValue, type ResolvedSkConfig } from "./config.ts";
import { UsageError } from "./args.ts";
import type { ConfigManagementServices } from "./config-operations.ts";
import type { ResolvedLiveConnection } from "./cli.ts";

function safeCurrentContext(): string | undefined {
	try { return readCurrentContext(resolveCliPaths()); } catch { return undefined; }
}
/** Node effects preserve the current identity/connection separation; no config reload occurs here. */
export function createNodeConfigServices(config: ResolvedSkConfig, resolveConnection: () => ResolvedLiveConnection, selectedProfile?: string): ConfigManagementServices {
	return {
		show: () => ({ values: configRows(config), current_context: safeCurrentContext() ?? null }),
		paths: () => ({ paths: (["project", "global", "defaults"] as const).map(scope => ({ scope, path: config.paths[scope], exists: existsSync(config.paths[scope]) })) }),
		contexts() {
			const paths = resolveCliPaths(), current = safeCurrentContext();
			const contexts = listProfileNames(paths).map(name => {
				try { const profile = loadProfileFromDisk(checkedProfileFile(paths, name)); return { name, current: name === current, url: profile.connection.url, db: profile.connection.db }; }
				catch (error) { return { name, current: name === current, error: error instanceof Error ? error.message : String(error) }; }
			});
			return { current: current ?? null, contexts };
		},
		useContext(name) {
			const paths = resolveCliPaths(), available = listProfileNames(paths);
			if (!available.includes(name)) throw new UsageError(`sk config use-context: no profile named '${name}'. Available: ${available.length === 0 ? "(none; configure one with `sk profile`)" : available.join(", ")}.`);
			try { return { context: name, path: writeCurrentContext(paths, name) }; }
			catch (error) { throw new UsageError(`sk config use-context: ${error instanceof Error ? error.message : String(error)}`); }
		},
		currentContext: () => ({ context: safeCurrentContext() ?? null }),
		view() {
			const context = safeCurrentContext();
			const name = selectedProfile ?? context;
			const login = () => {
				if (name === undefined) return {};
				try { return { login: loginProfileStatus(name, process.env) }; }
				catch { return {}; }
			};
			try {
				const r = resolveConnection();
				return { url: r.url, db: r.db, source: r.source, profile: r.profile ?? null, context: context ?? null,
					credential: r.token === undefined ? "none" : "resolved", ...login(),
					...(r.overriddenContext === undefined ? {} : { overridden_context: r.overriddenContext, reason: "the environment (SPELLKAVE_URL/SPELLKAVE_DB) wins over the current context" }),
					...(r.danglingContext === undefined ? {} : { dangling_context: r.danglingContext }) };
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				// sk-vqzv: a profile whose credential cannot be read still names its world.
				// Only for the profile that would have won: --profile, or the context when
				// the environment supplies no world. The SPELLKAVE_URL guard is an
				// unreachable safety net today: with it set, resolution does not fail here.
				const named = selectedProfile ?? (process.env.SPELLKAVE_URL ? undefined : context);
				const profile = named === undefined ? undefined : (() => {
					try { return loadProfileFromDisk(checkedProfileFile(resolveCliPaths(), named)); } catch { return undefined; }
				})();
				if (profile?.connection.url && profile.connection.db)
					return { url: profile.connection.url, db: profile.connection.db, source: selectedProfile === undefined ? "context" : "flag",
						profile: named, context: context ?? null, credential: "unavailable", credential_error: message, ...login(),
						// Kept as before, so that a script that tests `error` still sees the failure.
						error: message };
				return { url: null, db: null, source: null, context: context ?? null, ...login(), error: message };
			}
		},
		set(scope, key, value) { return { scope, key, value, path: setConfigValue(scope, key, value, config.paths, config.registry) }; },
		unset(scope, key) { const result = unsetConfigValue(scope, key, config.paths, config.registry); return { scope, key, value: null, removed: result.removed, path: result.path }; },
	};
}
