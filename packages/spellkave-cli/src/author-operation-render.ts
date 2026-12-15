import type { AuthorToolResult } from "@spellkave/author-tools";
import type { ToolContract } from "@spellkave/tool-contracts";
import type { ExploreLiveTarget } from "./explore-verbs.ts";
import { isDetailsJson, type RecordIo } from "./output.ts";
import { maybeEmitSvgDetailsOnTerminal } from "./spatial-graph-terminal.ts";

export function resultText(result: Pick<AuthorToolResult<unknown>, "content">): string {
	return result.content.filter((part): part is { type: "text"; text: string } => part.type === "text").map(part => part.text).join("\n");
}
export type AuthorRecordProjection = (record: Record<string, unknown>, format: RecordIo["format"], liveTarget: ExploreLiveTarget | undefined) => Record<string, unknown>;

/** Presentation only: original tool records, named docs prose and terminal SVG policy. */
export async function renderAuthorResult(result: AuthorToolResult<unknown>, rejected: boolean, options: {
	readonly definition: Pick<ToolContract, "name" | "cli">;
	readonly io: RecordIo;
	readonly publisher: Readonly<Record<string, unknown>>;
	readonly emitHints: boolean;
	readonly resultKind?: string;
	readonly renderToolRecords?: boolean;
	readonly binding?: ExploreLiveTarget;
	readonly projectRecord?: AuthorRecordProjection;
}) {
	const { definition: def, io, resultKind } = options;
	const text = resultText(result);
	const dumpsDetails = isDetailsJson(text, result.details);
	const emitNext = () => {
		if (options.emitHints && !rejected && def.cli?.examples !== undefined) io.hint(["Next:", ...def.cli.examples.map(example => `  ${example.command} — ${example.description}`)].join("\n"));
	};
	// Keep real tool prose; JSON dumps of details use the existing readable projection.
	if (io.format === "human" && !options.renderToolRecords && !dumpsDetails) {
		// Docs share their Markdown bytes with MCP and Pi, including trailing whitespace.
		io.rawHuman(def.name === "spellkave_docs" ? text : text.trimEnd());
		emitNext();
		return;
	}
	const projectedDetails = resultKind !== undefined && typeof result.details === "object" && result.details !== null && !Array.isArray(result.details)
		? result.details as Record<string, unknown> : undefined;
	const projectedKind = projectedDetails !== undefined && typeof projectedDetails.kind === "string" ? projectedDetails.kind : undefined;
	await maybeEmitSvgDetailsOnTerminal(io, result.details, { maxWidthCells: Math.max(40, process.stdout.columns ?? 100) });
	const projectedBody = projectedDetails === undefined ? undefined : Object.fromEntries(Object.entries(projectedDetails).filter(([key]) => key !== "kind" && !(io.format === "human" && key === "svg")));
	const details = io.format === "human" && typeof result.details === "object" && result.details !== null && !Array.isArray(result.details)
		? Object.fromEntries(Object.entries(result.details as Record<string, unknown>).filter(([key]) => key !== "svg")) : result.details;
	const record: Record<string, unknown> = projectedDetails === undefined
		? { kind: "tool_result", tool: def.name, ok: !rejected, ...(io.format === "human" && dumpsDetails ? {} : { text }), details, ...options.publisher }
		: { kind: resultKind, ok: !rejected, ...(projectedKind === undefined ? {} : { rowKind: projectedKind }), ...projectedBody, ...options.publisher };
	io.record(options.projectRecord && projectedDetails !== undefined ? options.projectRecord(record, io.format, options.binding) : record);
	emitNext();
}
