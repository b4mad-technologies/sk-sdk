/** Opt-in world-admin author delivery. Kept separate from caller-scoped authority. */
import { createAuthorFacingOperations, type AuthorToolContext, type AuthorToolResult } from "@spellkave/author-tools";
import { bindRosterOperations } from "@spellkave/tool-contracts/runtime";
import type { OperationContextBase } from "@spellkave/tool-contracts/operation";
import type { TSchema } from "typebox";
import { WorldOwnerRequired } from "./profile.ts";
import type { WorldBinding } from "../world-binding.ts";
import { registerCallerPiTools, type CallerPiApi, type CallerPiOptions } from "./index.ts";

/**
 * Driver-owned world-admin context, e.g. createWorldAuthorManifestPort and
 * createLiveAuthorTarget. This adds delivery only, never publisher credentials.
 * Host owns the world and supplied ports; closing this adapter aborts its binding.
 */
export function createLocalPublisherPiTools(pi: CallerPiApi, options: {
	enabled: true;
	world: WorldBinding;
	author: AuthorToolContext;
	invocation: OperationContextBase;
	measure?: CallerPiOptions["measure"];
}) {
	const { world } = options;
	function check() {
		if (options.enabled !== true) throw new Error("local_publisher_disabled: explicit opt-in required");
		world.assertOpen();
		if (world.session.readsAsWorldAdmin !== true)
			throw new WorldOwnerRequired();
	}
	check();
	const lifetime = new AbortController();
	const signal = AbortSignal.any([options.invocation.signal, world.signal, lifetime.signal]);
	const tools = bindRosterOperations<"per-call", AuthorToolContext, TSchema, AuthorToolResult<unknown>>({ ...options.invocation, signal,
		world: { kind: "per-call", connection: { url: world.binding.url, db: world.binding.db, profile: undefined }, client: options.author },
	}, toolCallId => createAuthorFacingOperations({ world: "per-call", context: () => options.author, toolCallId }));
	return registerCallerPiTools(pi, {
		tools() {
			check();
			return tools.map(tool => ({ ...tool, async execute(id: string, args: never) {
				check(); signal.throwIfAborted();
				return world.run(() => tool.execute(id, args));
			} }));
		},
		close() { lifetime.abort(); },
	}, { role: "AUTHOR", measure: options.measure });
}
