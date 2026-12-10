// A tool's contract examples feed both the model's example calls and the CLI
// help. Each generated `sk` line must parse back into exactly the example's
// args, so the two surfaces show the same call.
import { TOOL_CONTRACTS } from "@spellkave/tool-contracts";
import type { TSchema } from "typebox";
import { describe, expect, it } from "vitest";
import { deriveFlags, exampleCommand, parseToolArgs, shellWord, toolArgv } from "../args.ts";
import { EXIT_OK, runCli } from "../cli.ts";
import { collect } from "./helpers";

/** POSIX words of a command built by `shellWord`: bare words and single-quoted runs. */
function shellWords(command: string): string[] {
	const words: string[] = [];
	let word: string | undefined;
	for (let index = 0; index < command.length; index += 1) {
		const character = command[index]!;
		if (character === " ") {
			if (word !== undefined) words.push(word);
			word = undefined;
		} else if (character === "'") {
			const end = command.indexOf("'", index + 1);
			if (end === -1) throw new Error(`unterminated quote in ${command}`);
			word = (word ?? "") + command.slice(index + 1, end);
			index = end;
		} else if (character === "\\") {
			word = (word ?? "") + command[++index];
		} else {
			word = (word ?? "") + character;
		}
	}
	if (word !== undefined) words.push(word);
	return words;
}

const examples = TOOL_CONTRACTS.flatMap((tool) =>
	(tool.examples ?? []).map((example, index) => [`${tool.name} examples[${index}]`, tool, example] as const));

describe("contract examples as sk commands", () => {
	it("quotes words so the shell splits them back", () => {
		for (const word of ["plain/id_1", "two words", "it's", "{\"a\":[1,'b']}", ""]) {
			expect(shellWords(`sk ${shellWord(word)}`)).toEqual(["sk", word]);
		}
	});

	it.each(examples)("%s round-trips through the CLI parser", (_label, tool, example) => {
		const command = exampleCommand(tool.name, tool.parameters, example.args, tool.cli?.positionals);
		expect(command).toBeDefined();
		const [sk, name, ...argv] = shellWords(command!);
		expect([sk, name]).toEqual(["sk", tool.name.replace(/^spellkave_/, "")]);
		expect(parseToolArgs(deriveFlags(tool.parameters as TSchema), argv, tool.cli?.positionals)).toEqual(example.args);
	});

	it("uses declared positionals and leaves inexpressible args to hand-written examples", () => {
		const explain = TOOL_CONTRACTS.find(({ name }) => name === "spellkave_explain")!;
		expect(exampleCommand(explain.name, explain.parameters, { kind: "role", id: "dm" }, explain.cli?.positionals))
			.toBe("sk explain role dm");
		expect(toolArgv(deriveFlags(explain.parameters), { kind: "role", id: "dm", profile: "PLAYER_PROFILE" })).toBeUndefined();
		expect(toolArgv(deriveFlags(explain.parameters), { kind: 3, id: "dm" })).toBeUndefined();
	});

	it("shows the generated commands in tool help", async () => {
		const { io, out } = collect();
		expect(await runCli(["help", "explain"], io)).toBe(EXIT_OK);
		expect(out).toContainEqual(expect.stringContaining("sk explain role dm"));
		expect(out.join("\n")).not.toContain("{\"kind\":\"role\"");
	});
});
