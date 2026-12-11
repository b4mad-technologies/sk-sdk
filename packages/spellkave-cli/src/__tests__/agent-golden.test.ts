import { expect, it } from "vitest";
import { buildAgentArgv } from "../agent.ts";

// Byte-for-byte pi argv of the world roles. Change only on purpose: this is their lock-down.
it("keeps the dm argv", () => {
	expect(buildAgentArgv({ role: "dm", extension: "/dm.ts", profile: "p", model: "a/b", localPublisher: true, toolLoading: "all", extraArgs: ["--thinking", "high"] })).toEqual([
		"-e", "/dm.ts", "--no-approve", "--no-builtin-tools", "--no-extensions", "--no-mcp",
		"--no-skills", "--no-context-files", "--no-prompt-templates", "--tools", "spellkave_*",
		"--sk-profile", "p", "--model", "a/b", "--sk-local-publisher", "--sk-tool-loading", "all", "--thinking", "high",
	]);
});

it("keeps the player argv", () => {
	expect(buildAgentArgv({ role: "player", extension: "/player.ts", profile: "p", model: "a/b", extraArgs: ["--thinking", "high"] })).toEqual([
		"-e", "/player.ts", "--no-approve", "--no-builtin-tools", "--no-extensions", "--no-mcp",
		"--no-skills", "--no-context-files", "--no-prompt-templates", "--tools", "spellkave_*",
		"--sk-profile", "p", "--model", "a/b", "--thinking", "high",
	]);
});
