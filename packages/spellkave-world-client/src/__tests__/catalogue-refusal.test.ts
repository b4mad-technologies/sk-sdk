import manifestCodes from "@spellkave/bindings/manifest-diagnostic-codes.json" with { type: "json" };
import refusalCodes from "@spellkave/bindings/refusal-codes.json" with { type: "json" };
import { expect, it } from "vitest";
import { catalogueRefusal } from "../testing";

it("uses the active manifest catalogue description and preserves supplied details", () => {
	const details = { expected_generation: 1, current_generation: 2 };
	expect(catalogueRefusal("MF-APPLY-030", details)).toEqual({
		code: "MF-APPLY-030",
		message: manifestCodes["MF-APPLY-030"].description,
		retryable: false,
		details,
	});
});

it.each(["AUTH-DIRECT-001", refusalCodes.control[0]])("uses catalogue code %s without inventing a description", (code) => {
	if (!code) throw new Error("control catalogue is empty");
	expect(catalogueRefusal(code)).toEqual({ code, message: code, retryable: false, details: null });
});

it("rejects unknown and retired catalogue entries", () => {
	const retired = Object.entries(manifestCodes).find(([, entry]) => entry.status === "retired");
	if (!retired) throw new Error("no retired manifest diagnostic to exercise the fixture guard");
	expect(() => catalogueRefusal(retired[0])).toThrow("Unknown or retired");
	expect(() => catalogueRefusal("UNKNOWN-FIXTURE-CODE")).toThrow("Unknown or retired");
});
