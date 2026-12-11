import { afterEach, expect, it, vi } from "vitest";
import { reportConnectionDiagnostic } from "../connection-diagnostics.ts";

afterEach(() => vi.restoreAllMocks());
it.each([
	{ kind: "binding_drift_additive", additions: { tables: [], reducers: [] } },
	{ kind: "binding_drift_additive", additions: { tables: ["extra"], reducers: ["rExtra"] } },
])("suppresses only known additive metadata", diagnostic => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	reportConnectionDiagnostic(diagnostic);
	expect(warn).not.toHaveBeenCalled();
});
it.each([
	{ kind: "binding_drift_failure", missing: { tables: ["entity"] } },
	{ kind: "binding_drift_additive", additions: { tables: [], reducers: [] }, detail: "new warning" },
	{ kind: "binding_drift_additive", additions: { tables: [], reducers: [], detail: "new warning" } },
	{ kind: "binding_drift_additive", additions: { tables: [], reducers: "invalid" } },
	{ kind: "binding_drift_additive", additions: { tables: [1], reducers: [] } },
	{ kind: "binding_drift_additive", additions: null },
])("preserves real drift and unknown shapes", diagnostic => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	reportConnectionDiagnostic(diagnostic);
	expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify(diagnostic));
});
