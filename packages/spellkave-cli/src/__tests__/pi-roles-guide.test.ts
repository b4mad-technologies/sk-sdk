// Executes the commands of docs/guides/run-and-test/pi-roles.md: every
// `sk agent` command in its shell blocks parses and previews a pi command, and
// the limits its table names are the ones sk agent accepts.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LIMIT_FLAGS } from "../agent.ts";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

const guide = readFileSync(new URL("../../../../docs/guides/run-and-test/pi-roles.md", import.meta.url), "utf8");

/** `sk agent` commands of the guide's sh blocks, continuation lines joined. */
function guideCommands(): string[] {
	const blocks = [...guide.matchAll(/```sh\n([\s\S]*?)\n```/g)].map((match) => match[1]!.replaceAll("\\\n", " "));
	return blocks.flatMap((block) => block.split("\n")).map((line) => line.trim()).filter((line) => line.startsWith("sk agent "));
}

let root: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "sk-pi-roles-guide-"));
	writeFileSync(join(root, "brief.md"), "Play one scene.\n");
	vi.stubEnv("SPELLKAVE_HOME", root);
	vi.stubEnv("SK_PI_BINARY", "pi");
	vi.stubEnv("SK_AGENT_TOOL", "");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

function argv(command: string): string[] {
	const words = command.replaceAll('"$MODEL"', "provider/model")
		.replaceAll("<player-profile>", "player").replaceAll("<author-profile>", "author")
		.split(/\s+/).slice(1)
		.map((word) => word === "brief.md" ? join(root, "brief.md") : word === "run.jsonl" ? join(root, "run.jsonl") : word);
	if (words.includes("--print-command")) return words;
	const extras = words.indexOf("--");
	return extras < 0 ? [...words, "--print-command"] : [...words.slice(0, extras), "--print-command", ...words.slice(extras)];
}

it("keeps a shell example for each role and for a bounded headless run", () => {
	const commands = guideCommands();
	for (const role of ["player", "dm", "tester"]) expect(commands.some((command) => command.startsWith(`sk agent ${role} `)), role).toBe(true);
	expect(commands.some((command) => command.includes("--headless") && command.includes("--max-seconds"))).toBe(true);
});

it.each(guideCommands())("previews `%s`", async (command) => {
	const io = collect();
	const verifyOwner = vi.fn();
	const code = await runCli(argv(command), io.io, undefined, undefined, {
		plugins: { entries: [], load: vi.fn() },
		agentLaunch: { resolveExtension: () => "/role.ts", skCommand: () => ["/node", "/sk.js"], verifyOwner },
	});
	expect(io.err.join("\n")).toBe("");
	expect(code).toBe(0);
	expect(io.out.join("\n")).toMatch(/^'pi' /);
	expect(verifyOwner).not.toHaveBeenCalled();
});

it("names exactly the limits sk agent accepts", () => {
	const section = guide.slice(guide.indexOf("### Bound a headless run"), guide.indexOf("## What it runs"));
	const named = [...section.matchAll(/^\| `(--max-[a-z]+) <n>` \|/gm)].map((match) => match[1]);
	expect(named.sort()).toEqual([...LIMIT_FLAGS].sort());
});
