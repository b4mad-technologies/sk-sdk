// `sk skill`: the agent skill as a SKILL.md file. A core operation group, so a
// bare `sk skill` runs its default verb; `sk skill path` stays for scripts that
// locate the packaged file.
import { defineGroup, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";

export const SKILL_HELP = [
	"sk skill",
	"Prints the agent skill as a SKILL.md file: front matter (name, description) and the",
	"body with the live topic-area table, including loaded plugins. Plain sk prints the",
	"same body after a version and context line. Save the output to install the skill.",
	"--format json returns name, description, text and the packaged file's path.",
	"Exit: 0.",
].join("\n");

/** Where the packaged SKILL.md lives and its text with the live area table. */
export interface SkillSource {
	path(): string;
	text(): string;
}

const show = (source: () => SkillSource) => operationVerb(
	defineOperation({
		world: "none",
		name: "show",
		description: "Print the agent skill as a SKILL.md file",
		parameters: Type.Object({}),
		async run() {
			const skill = source();
			return { kind: "ok" as const, value: { path: skill.path(), ...parseSkill(skill.text()) } };
		},
	}),
	{
		render(outcome, { out }) {
			if (outcome.kind !== "ok") return;
			const { text, ...rest } = outcome.value;
			if (out.format === "human" && out.rawHuman) out.rawHuman(text.trimEnd());
			else out.record({ kind: "skill", ...rest, text });
		},
	},
);

const path = (source: () => SkillSource) => operationVerb(
	defineOperation({
		world: "none",
		name: "path",
		description: "Print where the packaged SKILL.md is installed",
		parameters: Type.Object({}),
		async run() {
			return { kind: "ok" as const, value: { path: source().path() } };
		},
	}),
	{
		render(outcome, { out }) {
			if (outcome.kind !== "ok") return;
			out.record({ kind: "skill_path", path: outcome.value.path });
			out.hint("Next: run sk skill to print the skill itself.");
		},
	},
);

/** Core command group `sk skill`, dispatched like `sk seat` and `sk area`. */
export const skillCommand = {
	name: "skill",
	help: SKILL_HELP,
	create({ skill }: { readonly skill: () => SkillSource }) {
		return defineGroup({ name: "skill", description: "The agent skill as a SKILL.md file", default: "show", children: [show(skill), path(skill)] });
	},
};

/** The parts of a SKILL.md: front matter name and description, and the whole text. */
export interface SkillText {
	readonly name: string;
	readonly description: string;
	readonly text: string;
}

/** Read name and description from SKILL.md front matter; the text stays verbatim. */
export function parseSkill(text: string): SkillText {
	const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
	const field = (key: string) => new RegExp(`^${key}:\\s*(.*)$`, "m").exec(front)?.[1]?.trim() ?? "";
	return { name: field("name"), description: field("description"), text };
}
