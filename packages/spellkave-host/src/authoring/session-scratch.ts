import {
	type AuthorWorkspace,
	createWorkspaceExplorationReader,
	type ExplorationPort,
} from "@spellkave/author-tools";

/**
 * The in-memory author scratch of one hosted session, owned by the session rather than by a
 * transport: a renewed connection keeps both its text and its `workspace` exploration identity,
 * so references from earlier answers stay valid while the scratch is unchanged.
 */
export interface SessionScratch {
	readonly workspace: AuthorWorkspace;
	readonly exploration: ExplorationPort;
}

/** A fresh, empty session scratch with its own stable `workspace` source identity. */
export function createSessionScratch(): SessionScratch {
	let toml: string | null = null;
	const workspace: AuthorWorkspace = {
		readToml: () => toml,
		writeToml: (text) => {
			toml = text;
			return "session-scratch";
		},
	};
	return {
		workspace,
		exploration: createWorkspaceExplorationReader({
			workspace,
			sourceId: globalThis.crypto.randomUUID(),
			name: "the session scratch workspace",
			hint: "The scratch keeps only validated writes; write it again with an authoring tool.",
		}),
	};
}
