import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { it } from "vitest";

it("ships current JSON Schemas and field documentation", () => {
	execFileSync(process.execPath, ["--import", "tsx", "scripts/generate-contract-schemas.ts", "--check"], {
		cwd: fileURLToPath(new URL("../../../../", import.meta.url)),
	});
});
