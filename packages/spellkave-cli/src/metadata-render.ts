import type { OutputSink } from "@spellkave/cli-plugin";
import type { MetadataValue } from "./metadata-operations.ts";

/** Render metadata once after the native invocation has settled and cleaned up. */
export function renderMetadata(value: MetadataValue, out: OutputSink, line: (text: string) => void): void {
	for (const record of value.records ?? []) out.record(record);
	for (const hint of value.hints ?? []) out.hint(hint);
	for (const text of value.lines ?? []) line(text);
	// The overview goes to stdout in every format; agents often read stdout only.
	if (value.overview !== undefined) {
		if (out.format === "human" && out.rawHuman) out.rawHuman(value.overview.lines.join("\n"));
		else out.record(value.overview.record);
	}
}
