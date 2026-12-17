/** Test/build gate only: compare evaluated surfaces with independent operation metadata. */
export interface CliSurface {
	path: readonly string[];
	operation: unknown;
	parameters: unknown;
	positionals?: readonly string[];
}
export function assertCliSurfaces(actual: readonly CliSurface[], registry: readonly CliSurface[]): void {
	const expected = new Map(registry.map(entry => [entry.path.join(" "), entry]));
	const seen = new Set<string>();
	for (const entry of actual) {
		const path = entry.path.join(" "), canonical = expected.get(path);
		if (!canonical || seen.has(path)) throw new Error(`Unregistered or duplicate CLI command: ${path}`);
		seen.add(path);
		if (entry.operation !== canonical.operation) throw new Error(`CLI command bypasses operation registry: ${path}`);
		if (JSON.stringify(entry.parameters) !== JSON.stringify(canonical.parameters)) throw new Error(`CLI schema drift: ${path}`);
		if (JSON.stringify(entry.positionals ?? []) !== JSON.stringify(canonical.positionals ?? [])) throw new Error(`CLI positional order drift: ${path}`);
		const properties = (entry.parameters as { properties?: object }).properties ?? {};
		if (new Set(entry.positionals).size !== (entry.positionals?.length ?? 0) || entry.positionals?.some(name => !Object.hasOwn(properties, name))) throw new Error(`Invalid CLI positional metadata: ${path}`);
	}
	for (const path of expected.keys()) if (!seen.has(path)) throw new Error(`Missing CLI command: ${path}`);
}
export interface McpSurface { name: string; inputSchema: unknown }
export function assertMcpSurfaces(actual: readonly McpSurface[], registry: readonly McpSurface[]): void {
	const expected = new Map(registry.map(entry => [entry.name, entry])), seen = new Set<string>();
	for (const entry of actual) {
		const canonical = expected.get(entry.name);
		if (!canonical || seen.has(entry.name)) throw new Error(`Unregistered or duplicate MCP tool: ${entry.name}`);
		seen.add(entry.name);
		if (JSON.stringify(entry.inputSchema) !== JSON.stringify(canonical.inputSchema)) throw new Error(`MCP schema drift: ${entry.name}`);
	}
	for (const name of expected.keys()) if (!seen.has(name)) throw new Error(`Missing MCP tool: ${name}`);
}
export function assertShrinkingExceptions(current: readonly { id: string }[], base: readonly { id: string }[]): void {
	const allowed = new Map(base.map(entry => [entry.id, JSON.stringify(entry)]));
	const seen = new Set<string>();
	for (const entry of current) {
		if (seen.has(entry.id) || allowed.get(entry.id) !== JSON.stringify(entry)) throw new Error(`Surface exception added or widened: ${entry.id}`);
		seen.add(entry.id);
	}
}
export function assertMcpDelegation(calls: readonly unknown[], name: string, args: unknown): void {
	const call = calls[0];
	const ports = Array.isArray(call) ? call[2] : undefined;
	const validPorts = ports === undefined || (ports && typeof ports === "object" && ports.signal instanceof AbortSignal &&
		Object.keys(ports).every(key => key === "signal" || (key === "progress" && typeof ports.progress === "function")));
	if (calls.length !== 1 || !Array.isArray(call) || call.length > 3 || !validPorts || JSON.stringify(call.slice(0, 2)) !== JSON.stringify([name, args])) throw new Error(`MCP callback bypasses operation registry: ${name}`);
}

/** A new branch/tag push has no previous commit; use fetched main history. */
export function surfaceComparisonBase(value: string | undefined): string {
	const candidate = value?.trim();
	return !candidate || /^0+$/.test(candidate) ? "origin/main" : candidate;
}
