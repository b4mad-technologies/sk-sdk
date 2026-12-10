// The gateway's production code keeps using the canonical tool contracts and the
// session-owned relay, and never reaches back into retired runtimes. If it breaks, a
// forbidden import has slipped in. Reads source files, no setup.

// keep-file(K4): import-graph drift gate

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function productionSources(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = resolve(directory, entry.name);
		if (entry.isDirectory()) return entry.name === "__tests__" ? [] : productionSources(path);
		return entry.isFile() && entry.name.endsWith(".ts") ? [path] : [];
	});
}

describe("production runtime imports", () => {
	it("uses canonical contracts and the session-owned relay seam", () => {
		const descriptorSource = readFileSync(resolve(import.meta.dirname, "../tools.ts"), "utf8");
		const relaySource = readFileSync(resolve(import.meta.dirname, "../daemon-handler.ts"), "utf8");
		expect(descriptorSource).toContain('from "@spellkave/tool-contracts"');
		expect(relaySource).toContain('from "@spellkave/host/player-tools"');
		// MCP may project complete results, while construction/execution stays in the daemon.
		const projectionImports = [...relaySource.matchAll(/import\s*\{([^}]+)\}\s*from\s*["']@spellkave\/tool-contracts\/runtime["']/g)]
			.flatMap(match => match[1]!.split(",").map(name => name.trim().replace(/^type\s+/, "")));
		expect(new Set(projectionImports)).toEqual(new Set(["isRosterToolResult", "projectRosterResult", "RosterToolResult"]));
		expect(`${descriptorSource}\n${relaySource}`).not.toContain("@spellkave/companion-agent");
		const sessionDaemon = resolve(
			import.meta.dirname,
			"../../../spellkave-host/src/node/daemon.ts",
		);
		const sessionObservability = resolve(
			import.meta.dirname,
			"../../../spellkave-host/src/node/observability.ts",
		);
		const sessionPackage = resolve(import.meta.dirname, "../../../spellkave-host/package.json");
		// Session is the serialized execution owner; MCP only attaches and relays.
		expect(readFileSync(sessionDaemon, "utf8")).toContain("createCallerSessionOperationTools");
		expect(readFileSync(sessionDaemon, "utf8")).not.toContain("@spellkave/companion-agent");
		expect(readFileSync(sessionObservability, "utf8")).toContain("PLAYER_TOOL_NAMES");
		// MCP -> session must not gain a transitive Pi agent runtime edge.
		expect(readFileSync(sessionPackage, "utf8")).not.toContain("@earendil-works/pi-agent-core");
	});

	it("never imports the companion-agent root barrel from any production source", () => {
		// The barrel re-exports spatial-graph, which imports @earendil-works/pi-tui —
		// a dev-only dependency absent from the pruned gateway image. A root-barrel
		// import took the public gateway down on 2026-08-20; import subpaths only.
		const srcDir = resolve(import.meta.dirname, "..");
		for (const path of productionSources(srcDir)) {
			const contents = readFileSync(path, "utf8");
			expect(contents, path).not.toContain("@spellkave/companion-agent");
		}
	});

	it("does not construct a PLAYER runtime or session", () => {
		const srcDir = resolve(import.meta.dirname, "..");
		for (const path of productionSources(srcDir)) {
			const contents = readFileSync(path, "utf8");
			expect(contents, path).not.toContain("createCallerSessionOperationTools");
			expect(contents, path).not.toContain("createToolRuntime");
			expect(contents, path).not.toContain("openSession");
		}
	});
});
