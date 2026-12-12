/** Human-readable explain content; structured details are kept separately. */
export function explainText(details: Record<string, unknown>): string {
	const lines = [`${details.kind} ${details.id ?? details.name ?? ""}`.trim()];
	const show = (name: string, value: unknown, indent: string) => {
		if (value === undefined) return;
		if (Array.isArray(value)) {
			lines.push(`${indent}${name}:${value.length === 0 ? " (none)" : ""}`);
			for (const entry of value) show("-", entry, `${indent}  `);
		} else if (typeof value === "object" && value !== null) {
			lines.push(`${indent}${name}:`);
			for (const [key, entry] of Object.entries(value)) show(key, entry, `${indent}  `);
		} else lines.push(`${indent}${name === "-" ? "-" : `${name}:`} ${String(value)}`);
	};
	if (details.ok === false) lines.push("Not found.");
	for (const [key, value] of Object.entries(details)) {
		if (["kind", "id", "name", "ok"].includes(key)) continue;
		show(key, value, "");
	}
	return lines.join("\n");
}
