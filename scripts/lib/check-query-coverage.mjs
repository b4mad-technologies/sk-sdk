import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Use this consumer's package resolution, with a disposable project and empty private homes. */
export function checkQueryCoverage(consumer, { workspace = false, scenario = "all" } = {}) {
	// Concurrent docs checks must still see a clean source revision while this
	// fixture exists. Package resolution remains within the selected consumer.
	const scratch = workspace ? join(consumer, "node_modules/.cache") : consumer;
	mkdirSync(scratch, { recursive: true });
	const root = mkdtempSync(join(scratch, "query-coverage-"));
	const script = join(root, "fixture.mjs");
	mkdirSync(join(root, "home"));
	writeFileSync(script, readFileSync(new URL("./query-coverage-fixture.mjs", import.meta.url)));
	const started = performance.now();
	try {
		if (workspace) execFileSync("git", ["check-ignore", "-q", root], { cwd: consumer });
		writeFileSync(join(root, "package.json"), '{"private":true,"type":"module"}\n');
		if (workspace) {
			// The repository root has no SDK dependencies of its own. Source tests
			// link the workspace packages only inside this disposable consumer.
			const scope = join(root, "node_modules/@spellkave");
			mkdirSync(scope, { recursive: true });
			for (const name of readdirSync(join(consumer, "packages"))) {
				const directory = join(consumer, "packages", name);
				const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
				if (manifest.name.startsWith("@spellkave/")) symlinkSync(directory, join(scope, manifest.name.slice(11)), "dir");
			}
		}
		execFileSync(process.execPath, ["--import", "tsx", script, scenario], { cwd: root, encoding: "utf8", stdio: "pipe",
			env: { PATH: process.env.PATH, HOME: join(root, "home"), USERPROFILE: join(root, "home"),
				XDG_CONFIG_HOME: join(root, "home/config"), XDG_STATE_HOME: join(root, "home/state"), XDG_CACHE_HOME: join(root, "home/cache"),
				SPELLKAVE_HOME: join(root, "home/spellkave"), SPELLKAVE_URL: "http://offline.invalid", SPELLKAVE_DB: "fixture",
				SPELLKAVE_PLUGIN_MANIFEST: join(root, "package.json"), SPELLKAVE_NO_UPDATE_CHECK: "1" } });
		console.log(`Query read coverage: package, CLI and MCP offline parity passed (${((performance.now() - started) / 1000).toFixed(1)}s)`);
	} finally { rmSync(root, { recursive: true, force: true }); }
}
