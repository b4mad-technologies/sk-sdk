import { playerFacingToolDefinitions } from "@spellkave/host/player-tools";
import type { OutputSink } from "@spellkave/cli-plugin";
import type { SessionManagementResult } from "./session-operations.ts";

/** Preserve session records and human next-step hints outside operation bodies. */
export function renderSessionManagement(out: OutputSink, result: SessionManagementResult, action: "list" | "stop" | "stop-all"): void {
	for (const row of result.rows) out.record(row);
	if (action === "list" && result.rows.length === 0) {
		const starter = playerFacingToolDefinitions.flatMap(definition => definition.cli?.examples ?? []).at(0);
		out.hint(["No player sessions are running.", "A session starts automatically with the first connected player command.",
			starter === undefined ? "Next: run sk list to browse PLAYER commands." : `Next: ${starter.command} — ${starter.description}`].join("\n"));
	} else out.hint(action === "list" ? "Next: run sk session stop <hash> to stop one listed session."
		: action === "stop-all" ? "Next: run sk session list to confirm no player sessions remain."
			: "Next: run sk session list to review the remaining player sessions.");
}
