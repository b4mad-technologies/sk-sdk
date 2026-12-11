import { createWorkspaceExplorationReader } from "@spellkave/author-tools";

/** The in-memory scratch of a hosted session as the `workspace` exploration source. */
export function sessionScratchExplorationReader(workspace: { readToml(): string | null }) {
	return createWorkspaceExplorationReader({
		workspace,
		sourceId: globalThis.crypto.randomUUID(),
		name: "the session scratch workspace",
		hint: "The scratch keeps only validated writes; write it again with an authoring tool.",
	});
}
