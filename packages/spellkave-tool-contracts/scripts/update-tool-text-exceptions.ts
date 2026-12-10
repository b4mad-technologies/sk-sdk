// Removes fixed findings from the tool-text exception list and lowers the
// per-roster ceilings to today's totals. It never adds a finding or raises a
// ceiling: a new finding makes it fail, like the gate test. Without an
// existing file it writes the current state, which is how the list was frozen.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { TOOL_ROLES, type ToolRole } from "../src/contract-data";
import { TOOL_CONTRACTS, toolContractsForRole } from "../src/metadata";
import {
	TOOL_TEXT_CEILINGS_FILE,
	TOOL_TEXT_EXCEPTIONS_FILE,
	TOOL_TEXT_RULES,
	addedFindingsMessage,
	compareToolTextExceptions,
	findingKey,
	formatToolTextExceptions,
	parseToolTextExceptions,
	toolTextFindings,
	toolTextSize,
} from "../src/tool-text-rules";

const root = resolve(import.meta.dirname, "../../..");
const exceptionsPath = join(root, TOOL_TEXT_EXCEPTIONS_FILE);
const ceilingsPath = join(root, TOOL_TEXT_CEILINGS_FILE);

const findings = TOOL_CONTRACTS.flatMap(toolTextFindings);
let failed = false;

if (existsSync(exceptionsPath)) {
	const listed = parseToolTextExceptions(readFileSync(exceptionsPath, "utf8"));
	const { added, stale } = compareToolTextExceptions(findings, listed);
	if (added.length) {
		console.error(addedFindingsMessage(added));
		failed = true;
	} else {
		writeFileSync(exceptionsPath, formatToolTextExceptions(findings.map(findingKey)));
		console.log(`${TOOL_TEXT_EXCEPTIONS_FILE}: ${stale.length} fixed finding(s) removed.`);
	}
} else {
	writeFileSync(exceptionsPath, formatToolTextExceptions(findings.map(findingKey)));
	console.log(`${TOOL_TEXT_EXCEPTIONS_FILE}: created with ${findings.length} finding(s).`);
}

const totals = Object.fromEntries(TOOL_ROLES.map((role) =>
	[role, toolContractsForRole(role).reduce((sum, tool) => sum + toolTextSize(tool).total, 0)])) as Record<ToolRole, number>;
const previous: Partial<Record<ToolRole, number>> = existsSync(ceilingsPath) ? JSON.parse(readFileSync(ceilingsPath, "utf8")) : {};
const ceilings = {} as Record<ToolRole, number>;
for (const role of TOOL_ROLES) {
	const ceiling = previous[role];
	if (ceiling !== undefined && totals[role] > ceiling) {
		console.error(`${role} roster: ${totals[role]} model-visible characters exceed the ceiling ${ceiling}. Shorten tool text in this roster.`);
		failed = true;
	}
	ceilings[role] = Math.min(ceiling ?? totals[role], totals[role]);
}
if (!failed) writeFileSync(ceilingsPath, JSON.stringify(ceilings, null, "\t") + "\n");

console.log("Open findings by rule:");
for (const rule of TOOL_TEXT_RULES) console.log(`  ${rule}: ${findings.filter((finding) => finding.rule === rule).length}`);
console.log("Open findings and size by roster:");
for (const role of TOOL_ROLES) {
	const names = new Set(toolContractsForRole(role).map(({ name }) => name));
	console.log(`  ${role}: ${findings.filter(({ tool }) => names.has(tool)).length} findings, ${totals[role]} of ${ceilings[role] ?? previous[role]} characters`);
}
const rostered = new Set(TOOL_ROLES.flatMap((role) => toolContractsForRole(role).map(({ name }) => name)));
console.log(`  in no roster: ${findings.filter(({ tool }) => !rostered.has(tool)).length} findings`);
if (failed) process.exitCode = 1;
