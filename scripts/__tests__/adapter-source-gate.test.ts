import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { sourceExceptions, type SurfaceException } from "../lib/adapter-source-inventory.ts";
import { assertShrinkingExceptions, surfaceComparisonBase } from "../lib/adapter-surface-gate.ts";

const root = resolve(import.meta.dirname, "../.."), file = "scripts/adapter-surface-exceptions.json";
const exceptions = JSON.parse(readFileSync(resolve(root, file), "utf8")) as SurfaceException[];
it("lists every remaining handwritten adapter branch without stale or widened exceptions", () => {
	expect(sourceExceptions(root)).toEqual(exceptions.filter(entry => !entry.id.startsWith("mcp-wire:")));
});
it("allows the exception list only to shrink against the PR base", () => {
	// CI supplies its exact target base. Local runs compare the branch point;
	// the initial introduction has no old file, so an empty historical file is
	// not mistaken for an existing ratchet.
	const base = surfaceComparisonBase(process.env.BASE_SHA);
	const ancestor = execFileSync("git", ["merge-base", "HEAD", base], { cwd: root, encoding: "utf8" }).trim();
	const exists = execFileSync("git", ["ls-tree", ancestor, "--", file], { cwd: root, encoding: "utf8" }).trim();
	if (exists) assertShrinkingExceptions(exceptions, JSON.parse(execFileSync("git", ["show", `${ancestor}:${file}`], { cwd: root, encoding: "utf8" })));
});
it("rejects additions, rewrites and duplicate exceptions; accepts removals", () => {
	const old = [{ id: "old", reason: "bounded" }];
	expect(() => assertShrinkingExceptions([], old)).not.toThrow();
	for (const next of [[...old, { id: "new" }], [{ id: "old", reason: "wider" }], [...old, ...old]]) expect(() => assertShrinkingExceptions(next, old)).toThrow("added or widened");
});
it("finds bypass branches and registrations in new files, arrows and methods", async () => {
	const { inventorySource } = await import("../lib/adapter-source-inventory.ts");
	for (const source of [
		'export function run(command) { if (command === "bypass") return 0; }',
		'export const run = (command) => { if (command === "bypass") return 0; };',
		'export const adapter = { run(command) { if (command === "bypass") return 0; } };',
		'export const run = (toolName) => toolName === "spellkave_query" ? handwritten() : generic();',
		'export const install = server => server.registerTool("bypass", {}, () => ({}));',
	]) {
		const found = inventorySource("new-adapter-operations.ts", source);
		expect(found, source).not.toEqual([]);
		expect(() => assertShrinkingExceptions(found, exceptions)).toThrow("added or widened");
	}
});

it.each([undefined, "", "  ", "0".repeat(40)])("uses fetched main for a missing/new-tag push base: %s", value => {
	const expected = execFileSync("git", ["merge-base", "HEAD", "origin/main"], { cwd: root, encoding: "utf8" }).trim();
	const actual = execFileSync("git", ["merge-base", "HEAD", surfaceComparisonBase(value)], { cwd: root, encoding: "utf8" }).trim();
	expect(actual).toBe(expected);
});
it("retains an explicit PR base commit", () => {
	const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
	expect(surfaceComparisonBase(head)).toBe(head);
});
