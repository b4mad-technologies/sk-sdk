// A test-only plugin using native operations and separate CLI rendering.
import { defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";

const hello = operationVerb(defineOperation({
	world: "none", name: "hello", description: "Greet someone, stamped with the host clock.",
	parameters: Type.Object({ name: Type.String({ description: "Who to greet." }), shout: Type.Optional(Type.Boolean({ description: "Upper-case the greeting." })) }),
	async run(params, ctx) {
		const text = `hello ${params.name}`;
		return { kind: "ok", value: { kind: "greeting", text: params.shout ? text.toUpperCase() : text, at: ctx.host.now(), format_source: ctx.config["output.format"]?.source } };
	},
}), { positionals: ["name"], render(outcome, ctx) { if (outcome.kind === "ok") ctx.out.record(outcome.value); } });

const readNote = operationVerb(defineOperation({
	world: "none", name: "read", description: "Read a note through the host seam.",
	parameters: Type.Object({ path: Type.String() }), rejections: ["missing"] as const,
	async run(params, ctx) {
		const contents = ctx.host.readFile(params.path);
		return contents === null ? { kind: "rejected", code: "missing", message: params.path } : { kind: "ok", value: { kind: "note", contents } };
	},
}), { render(outcome, ctx) { ctx.out.record(outcome.kind === "ok" ? outcome.value : { kind: "note_missing", path: outcome.message }); } });

export default definePlugin({ package: "@example/demo", root: defineGroup({ name: "demo", description: "Demo plugin for the sk plugin contract tests.", children: [hello,
	defineGroup({ name: "notes", description: "Note commands.", children: [readNote] }),
] }) });
