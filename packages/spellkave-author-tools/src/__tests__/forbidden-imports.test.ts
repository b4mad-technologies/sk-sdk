import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const forbidden = [
	"node:",
	"@spellkave/world-client",
	"@spellkave/session",
	"@spellkave/tool-authoring/node",
	"@spellkave/companion-agent",
	"@earendil-works/pi",
];

function sources(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory()
			? ["__tests__", "node"].includes(entry.name)
				? []
				: sources(path)
			: [readFileSync(path, "utf8")];
	});
}

describe("browser-safe authoring boundary", () => {
	it("keeps delivery, SDK, Node, and legacy compatibility out of canonical execution", () => {
		const imports = sources(join(root, "src")).flatMap((source) =>
			[
				...source.matchAll(/\b(?:import|export)\s+(?:[^"'();]*?\s+from\s+)?["']([^"']+)["']/g),
				...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
			].map((match) => {
				if (match[1] === undefined) throw new Error("missing import capture");
				return match[1];
			}),
		);
		expect(imports.some((entry) => entry && /(?:^|\/)node(?:\/|$)/.test(entry))).toBe(false);
		for (const specifier of forbidden)
			expect(imports.some((entry) => entry.includes(specifier))).toBe(false);
	});
});
