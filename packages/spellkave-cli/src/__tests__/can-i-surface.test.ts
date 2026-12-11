// The admission probe behind `sk can-i` is for world authors only: the
// shipped PLAYER tools, the DM seat (`DmSeatPort`) and the non-author part
// of the tool contracts never call it. This test reads those sources and fails
// when one of them names the probe. Reads repository files; no node.
// Decided in ADR-0148 D-4.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { toolContractsForRole } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

function callsProbe(source: string): boolean {
	return source.includes("probe_manipulate") || source.includes("probeManipulate");
}

describe("shipped surfaces do not call the probe", () => {
	it("fails when a fixture adds the call", () => {
		expect(callsProbe("await conn.procedures.probeManipulate({})")).toBe(true);
	});

	it("passes on the PLAYER tools, the DM roster source, and DmSeatPort", () => {
		const rel = "packages/spellkave-play-tools/src/tools.ts";
		expect(callsProbe(readFileSync(resolve(repo, rel), "utf8")), rel).toBe(false);
		for (const role of ["PLAYER", "DM"] as const) {
			const descriptors = toolContractsForRole(role).map(({ parameters: _parameters, ...descriptor }) => descriptor);
			expect(callsProbe(JSON.stringify(descriptors)), `${role} tool descriptors`).toBe(false);
		}
	});
});
