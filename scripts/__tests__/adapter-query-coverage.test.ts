import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { checkQueryCoverage } from "../lib/check-query-coverage.mjs";

// Keep each caller matrix independently bounded by the existing five-second gate.
// Installed acceptance runs all of them together against emitted packages.
it.each(["availability", "owner", "publisher", "player", "tags"] as const)(
	"keeps unavailable and proven empty reads distinct through package, CLI and MCP (%s)", scenario => {
		checkQueryCoverage(fileURLToPath(new URL("../..", import.meta.url)), { workspace: true, scenario });
	},
);

it("delivers exact u64 entity quantities through package, CLI, daemon codec and MCP wire", () => {
	checkQueryCoverage(fileURLToPath(new URL("../..", import.meta.url)), { workspace: true, scenario: "quantities" });
});
