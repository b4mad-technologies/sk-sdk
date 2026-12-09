import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sourceRoot = join(packageRoot, "src");
const forbidden = [
	"node:",
	"@spellkave/world-client",
	"spacetimedb",
	"@earendil-works/pi",
	"@modelcontextprotocol/",
	"@spellkave/companion-agent",
	"@spellkave/agent-observability",
	"@spellkave/world-map",
	"test-helper",
];

function productionSources(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return entry.name === "__tests__" ? [] : productionSources(path);
		return entry.name.endsWith(".ts") ? [readFileSync(path, "utf8")] : [];
	});
}

function capturedSpecifier(match: RegExpMatchArray): string {
	const specifier = match[1];
	if (specifier === undefined) throw new Error("missing import specifier capture");
	return specifier;
}

function importSpecifiers(source: string): string[] {
	const staticImports = [
		...source.matchAll(/\b(?:import|export)\s+(?:[^"'();]*?\s+from\s+)?["']([^"']+)["']/g),
	].map(capturedSpecifier);
	const dynamicImports = [...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map(
		capturedSpecifier,
	);
	return [...staticImports, ...dynamicImports];
}

describe("production dependency boundary", () => {
	it("has no forbidden production import or package dependency", () => {
		const imports = productionSources(sourceRoot).flatMap(importSpecifiers);
		for (const token of forbidden) {
			expect(imports.some((specifier) => specifier.includes(token))).toBe(false);
		}
		const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as {
			dependencies?: Record<string, string>;
			exports?: Record<string, string | { types?: string; default?: string }>;
		};
		expect(manifest.dependencies).toEqual({
			"@spellkave/world-model": "workspace:*",
			typebox: "1.1.38",
		});
		for (const entry of Object.values(manifest.exports ?? {})) {
			if (typeof entry === "string") {
				expect(entry).toMatch(/^\.\/(?:schemas\/[^/]+|contracts\/\*)\.json$/);
			} else {
				for (const target of Object.values(entry)) expect(target).toMatch(/^\.\/src\//);
			}
		}
	});
});
