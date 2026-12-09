import { isManifestAlreadyApplied as sdkClassifier } from "@spellkave/world-client";
import { refusalError } from "@spellkave/world-client/testing";
import { isManifestAlreadyApplied } from "@spellkave/session/node";
import { describe, expect, it } from "vitest";

describe("isManifestAlreadyApplied", () => {
	it("reuses the SDK classifier and follows wrapped refusal envelopes", () => {
		expect(isManifestAlreadyApplied).toBe(sdkClassifier);
		expect(isManifestAlreadyApplied(refusalError("MF-APPLY-012"))).toBe(true);
		expect(isManifestAlreadyApplied(new Error("wrapped", { cause: refusalError("MF-APPLY-012") }))).toBe(true);
	});
	it("does not swallow other codes, misleading prose or transport failures", () => {
		expect(isManifestAlreadyApplied(refusalError("MF-APPLY-053", { message: "MF-APPLY-012 manifest already applied", details: { code: "MF-APPLY-012" } }))).toBe(false);
		expect(isManifestAlreadyApplied(new Error("MF-APPLY-012 manifest already applied"))).toBe(false);
		expect(isManifestAlreadyApplied(new Error("connection lost"))).toBe(false);
	});
});
