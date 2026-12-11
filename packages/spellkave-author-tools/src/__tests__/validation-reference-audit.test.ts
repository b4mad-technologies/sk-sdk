import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { VALIDATION_AUGMENT_KINDS, VALIDATION_REFERENCE_KINDS } from "../validation-reference-kinds";

const audit = JSON.parse(readFileSync(new URL("./fixtures/validation-reference-audit.json", import.meta.url), "utf8")) as {
	validator_version: string;
	validator_wasm_sha256: string;
	diagnostic_codes: string[];
	checks: { codes: string[]; kinds: string[]; coverage: string; note: string }[];
};

describe("pinned validator reference audit", () => {
	it("requires a fresh audit when the validator gains or changes checks, even under an existing code", () => {
		const entry = createRequire(import.meta.url).resolve("@spellkave/validate-wasm");
		const wasm = readFileSync(join(dirname(entry), "index_bg.wasm"));
		expect([...new Set(wasm.toString("latin1").match(/MF-VAL-\d{3}/g))].sort(),
			"Update the reference audit for newly introduced or retired diagnostics").toEqual(audit.diagnostic_codes);
		expect(createHash("sha256").update(wasm).digest("hex"),
			"Re-audit reference targets when the pinned validator binary changes; a new check can reuse an existing code").toBe(audit.validator_wasm_sha256);
	});

	it("covers every catalog marked as borrowed in the audit", () => {
		const kinds = new Set<string>([...VALIDATION_AUGMENT_KINDS, ...VALIDATION_REFERENCE_KINDS]);
		for (const check of audit.checks) {
			if (!["vocabulary", "closure"].includes(check.coverage)) continue;
			for (const kind of check.kinds) expect(kinds.has(kind), `${check.codes.join(", ")} -> ${kind}`).toBe(true);
		}
	});
});
