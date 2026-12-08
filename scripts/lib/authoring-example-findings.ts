/** Executed reference examples are success examples; none expect fatal findings. */
export function assertNoFatalFindings(exampleName: string, result: unknown): void {
  function visit(value: unknown): void {
    if (value === null || typeof value !== "object") return;
    if ("severity" in value && value.severity === "fatal") {
      throw new Error(`Authoring example ${exampleName} returned an unexpected fatal finding: ${JSON.stringify(value)}`);
    }
    for (const child of Object.values(value)) visit(child);
  }
  visit(result);
}
