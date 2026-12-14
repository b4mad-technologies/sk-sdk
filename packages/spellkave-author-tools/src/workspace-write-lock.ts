import type { AuthorWorkspace } from "./authoring.ts";

export const WORKSPACE_LOCK_TIMEOUT_MS = 5_000;

export class WorkspaceLockError extends Error {
	constructor(lock: string, gate = false) {
		super(`Scratch workspace write refused: another writer holds the lock '${lock}'. Timed out waiting for exclusive access; nothing was written.` +
			(gate ? " It is safe to delete this gate file if no sk writer is running." : ""));
		this.name = "WorkspaceLockError";
	}
}

const queues = new WeakMap<object, Promise<void>>();
/** A bounded async mutex, also used for hosted in-memory scratch workspaces. */
export async function withWorkspaceMutex<T>(key: object, lock: string, write: () => Promise<T>, timeoutMs = WORKSPACE_LOCK_TIMEOUT_MS): Promise<T> {
	const previous = queues.get(key) ?? Promise.resolve();
	let release!: () => void;
	const current = new Promise<void>(resolve => { release = resolve; });
	const tail = previous.then(() => current);
	queues.set(key, tail);
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([previous, new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new WorkspaceLockError(lock)), timeoutMs);
		})]);
		clearTimeout(timer);
		return await write();
	} finally {
		clearTimeout(timer);
		release();
		void tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
	}
}

export function withWorkspaceWriteLock<T>(workspace: AuthorWorkspace, write: () => Promise<T>): Promise<T> {
	return workspace.withWriteLock ? workspace.withWriteLock(write)
		: withWorkspaceMutex(workspace, "session scratch workspace", write);
}

/** Every operation capable of persisting scratch rows, including rollback paths. */
const SCRATCH_WRITE_TOOLS = new Set([
	"spellkave_write_rows", "spellkave_place", "spellkave_author_place",
	"spellkave_link_places", "spellkave_bind_edge_affordance", "spellkave_set_movement_default",
	"spellkave_set_metadata", "spellkave_attach_map_layer", "spellkave_bind_actor",
	"spellkave_tag_entity", "spellkave_equip_item", "spellkave_stow_item",
	"spellkave_remove_entity", "spellkave_grant_role", "spellkave_apply_manifest_delta",
]);
export function writesScratchWorkspace(name: string): boolean {
	return name.startsWith("spellkave_define_") || SCRATCH_WRITE_TOOLS.has(name);
}
