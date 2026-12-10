import { measureToolPrompts } from "../packages/spellkave-tool-contracts/src/tool-prompt.ts";

const args = process.argv.slice(2);
if (args.some(arg => arg !== "--json")) throw new Error("Usage: pnpm tool-prompt:report [--json]");
const report = measureToolPrompts();
if (args.includes("--json")) {
	console.log(JSON.stringify(report, null, 2));
} else {
	console.log("Tool prompt estimate: ceil((description + compact schema JSON + snippet/guidelines) chars / 4).");
	console.log("Field descriptions are a subset of schema chars. Excludes provider framing and other context.\n");
	for (const role of report) {
		console.log(`${role.role}: ${role.tools.length} tools; ${role.totalChars} chars; ~${role.estimatedTokens} tokens`);
		console.log("Tool | Description | Schema JSON | Field descriptions | Prompt text | Total | Est. tokens");
		console.log("--- | ---: | ---: | ---: | ---: | ---: | ---:");
		for (const tool of [...role.tools, { ...role, name: "TOTAL" }]) {
			console.log([tool.name, tool.descriptionChars, tool.parameterSchemaChars,
				tool.fieldDescriptionChars, tool.promptTextChars, tool.totalChars, tool.estimatedTokens].join(" | "));
		}
		console.log();
	}
}
