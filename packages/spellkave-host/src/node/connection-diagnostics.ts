/** Quiet known additive schema metadata; preserve real drift and future diagnostic shapes. */
export function reportConnectionDiagnostic(line: object): void {
	const diagnostic = line as Record<string, unknown>;
	const additions = diagnostic.additions;
	// The SDK keeps the full surface for its consumers. Interactive surfaces only
	// suppress this known informational diagnostic; preserve
	// unknown shapes and new metadata instead of hiding future warnings.
	if (
		diagnostic.kind === "binding_drift_additive" &&
		Object.keys(diagnostic).length === 2 &&
		additions !== null &&
		typeof additions === "object" &&
		Object.keys(additions).length === 2 &&
		"tables" in additions &&
		"reducers" in additions &&
		Array.isArray(additions.tables) &&
		Array.isArray(additions.reducers) &&
		additions.tables.every((name) => typeof name === "string") &&
		additions.reducers.every((name) => typeof name === "string")
	) {
		return;
	} else {
		console.warn(JSON.stringify(line));
	}
}
