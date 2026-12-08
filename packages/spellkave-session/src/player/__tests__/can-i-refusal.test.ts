import { describe, expect, it } from "vitest";
import { mapProcedureResult } from "../../authoring/live-can-i-port";

describe("probe caller refusals", () => {
	it.each(["SEAT-PIN-001", "MF-APPLY-015"])("preserves %s through the tool projection", (code) => {
		const probe = mapProcedureResult({ tag: "RefusedCaller", value: { code } });
		expect(probe).toEqual({ kind: "refused_caller", code });
	});
});
