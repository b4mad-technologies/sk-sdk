import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { checkQueryCoverage } from "../lib/check-query-coverage.mjs";

it("keeps unavailable and proven empty reads distinct through package, CLI and MCP", () => {
	checkQueryCoverage(fileURLToPath(new URL("../..", import.meta.url)), { workspace: true });
});
