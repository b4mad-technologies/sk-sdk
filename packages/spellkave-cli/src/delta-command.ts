// `sk delta`: offline work on a delta file. A core operation group, so its verbs
// share flag parsing, validation and exit codes with every other operation.
import { join, resolve } from "node:path";
import { defineGroup, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
import { UsageError } from "./args.ts";
import { fileOperationResult } from "./file-operation-render.ts";
import { createValidationFileOperations, type ValidationFileServices } from "./file-operations.ts";

export const DELTA_HELP = [
	"sk delta — Inspect a delta offline, or export the scratch as a delta file to keep",
	"",
	"sk delta inspect <delta.toml> --against <roots...>",
	"sk delta export [<delta.toml>] [--out <file>] --against <roots...>",
	"",
	"Roots are manifest files or directories containing manifest.toml; --against may repeat.",
	"",
	"inspect validates with the same context as sk validate --bundle --dep <root>..., then reports",
	"scaffold bundle headers a root already defines, potential preservation-sensitive rows, git",
	"tracking, unkeyed regression kinds and census recapture guidance. Read-only and offline:",
	"roots do not establish live state or ownership.",
	"With --format json, emits one delta_inspect_result record. Advisory risks do not fail.",
	"",
	"export writes a delta without the [[bundles]] headers that the write tools scaffold for",
	"bundles a root defines; such a header would replace the root's own bundle row. Without a",
	"path it reads the scratch workspace (--workspace). Every other row stays. A header counts",
	"as scaffolded while its description is the scaffold sentence, also after other fields of",
	"it were edited; a header from define_bundle, or with a description of your own, stays.",
	"With --out it writes that file, never the delta or a root; without, it prints the TOML.",
	"A delta with [[include]] rows is refused: export takes one file. It does not validate,",
	"does not change the scratch and sends nothing.",
	"With --format json, emits one delta_export_result record (with `toml` when --out is absent).",
	"",
	"Exit: 0 valid context or export done, 2 fatal diagnostics or missing includes (inspect),",
	"1 usage/input/tool failure.",
].join("\n");

const against = Type.Array(Type.String(), { minItems: 1, description: "Dependency roots: manifest files or directories containing manifest.toml." });

/**
 * `--against a b` names several roots after one flag. The shared parser takes one value per
 * flag, so each further value gets its own `--against`. It also reads a value that starts
 * with `[` as a JSON list; a root whose name starts with `[` and is no such list is passed
 * as a list of one, so it stays a path. A verb called without the flag gets the flag's own
 * message instead of a schema message.
 */
export function repeatAgainst(tokens: readonly string[]): string[] {
	const spread: string[] = [];
	let values = -1;
	let named = false;
	for (const token of tokens) {
		if (token === "--against") values = 0;
		else if (token.startsWith("-")) values = -1;
		else if (values >= 0) {
			if (values++ > 0) spread.push("--against");
			spread.push(isStringList(token) || !token.trimStart().startsWith("[") ? token : JSON.stringify([token]));
			continue;
		}
		named ||= token === "--against" || token.startsWith("--against=") || token === "--json" || token.startsWith("--json=");
		spread.push(token);
	}
	const verb = tokens[1];
	if (!named && (verb === "inspect" || verb === "export"))
		throw new UsageError("--against: requires at least one dependency root.");
	return spread;
}

function isStringList(text: string): boolean {
	try {
		const value: unknown = JSON.parse(text);
		return Array.isArray(value) && value.every((entry) => typeof entry === "string");
	} catch {
		return false;
	}
}

/** Core command group `sk delta`, dispatched like `sk seat` and `sk skill`. */
export const deltaCommand = {
	name: "delta",
	help: DELTA_HELP,
	argv: repeatAgainst,
	create({ fileServices, workspaceDir }: { readonly fileServices: ValidationFileServices; readonly workspaceDir: string }) {
		const files = createValidationFileOperations(fileServices);
		const inspect = operationVerb(
			defineOperation({
				world: "none",
				name: "inspect",
				description: "Check a delta against its roots: validation, scaffold headers, preservation risks and regression obligations",
				parameters: Type.Object({ path: Type.String({ description: "The delta file." }), against }),
				rejections: files.delta.rejections,
				run: ({ path, against: roots }, context) => files.delta.run({ path, roots }, context),
			}),
			{
				positionals: ["path"],
				render(outcome, { out }) {
					out.record({ kind: "delta_inspect_result", ...fileOperationResult(outcome) });
				},
			},
		);
		const exportVerb = operationVerb(
			defineOperation({
				world: "none",
				name: "export",
				description: "Write the scratch workspace, or a delta file, without scaffold bundle headers a root defines",
				parameters: Type.Object({
					path: Type.Optional(Type.String({ description: "The delta file. Default: the scratch workspace's manifest.toml." })),
					against,
					out: Type.Optional(Type.String({ description: "File to write. Without it the answer carries the TOML." })),
				}),
				run: ({ path, against: roots, out }, context) =>
					files.deltaExport.run(
						{ path: path ?? join(resolve(workspaceDir), "manifest.toml"), roots, ...(out === undefined ? {} : { out }) },
						context,
					),
			}),
			{
				positionals: ["path"],
				render(outcome, { out }) {
					const result = fileOperationResult(outcome);
					const removed = result.removedScaffoldBundles;
					// A person who asks for the text gets the text alone on stdout, so it can be piped to a file.
					if (result.out === null && out.format === "human" && out.rawHuman) {
						out.rawHuman((result.toml ?? "").replace(/\n$/, ""));
						out.err(removed.length === 0
							? "sk delta export: no scaffold bundle header to remove."
							: `sk delta export: left out the scaffold bundle header of ${removed.join(", ")}.`);
						return;
					}
					out.record({ kind: "delta_export_result", ...result });
					if (result.out !== null) out.hint(`Next: sk delta inspect <file> --against <roots...> checks the written file against its roots.`);
				},
			},
		);
		return defineGroup({
			name: "delta",
			description: "Inspect a delta offline, or export the scratch as a delta file to keep",
			children: [inspect, exportVerb],
		});
	},
};
