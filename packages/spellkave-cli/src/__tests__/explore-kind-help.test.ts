// A fresh agent could not tell which --kind selects a place; the help names
// the place kinds, and each named kind is one the explorer declares.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { EXIT_OK, runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

it("names real row kinds, including the place kind, in sk explore search --help", async () => {
	const io = collect();
	expect(await runCli(["explore", "search", "--help"], io.io)).toBe(EXIT_OK);
	const text = [...io.out, ...io.err].join("\n");
	expect(text).toContain("place_nodes for a place");
	const declared = readFileSync(new URL("../../../spellkave-author-tools/src/exploration-manifest.ts", import.meta.url), "utf8");
	for (const [kind, collection] of [["place_nodes", "places"], ["place_graphs", "places"], ["entity_definitions", "definitions"], ["entities", "instances"], ["actors", "instances"]]) {
		expect(declared, kind).toMatch(new RegExp(`\\t${kind}: \\{\\n\\t\\tcollection: "${collection}"`));
	}
});
