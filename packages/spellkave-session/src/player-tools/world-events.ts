// Connection-following event feed used by in-process PLAYER hosts, including
// Coven. The SDK owns one cursor per connection. This stable feed delegates
// every operation to the current connection so reconnects cannot retain an
// old cursor. The first drain primes quietly; hosts must keep the connection
// alive across turns to observe events between tool calls.

import type { WorldEvent, WorldEventBuilder } from "@spellkave/session/player";
import { renderWorldEventLine } from "@spellkave/tool-contracts/runtime";

/**
 * Getter for the current connection’s event cursor; returning undefined represents a
 * disconnected host.
 */
export interface WorldEventFeedDeps {
	/**
	 * The active connection's world-event cursor, or `undefined` while
	 * disconnected. A THUNK, not a value — it must follow
	 * `controller.active()` the same way other host ports do, so a
	 * reconnect resolves to the NEW connection's cursor instead of forwarding
	 * to one from a connection that already ended.
	 */
	active: () => WorldEventBuilder | undefined;
}

/**
 * Stable forwarding event feed that follows the active connection instead of keeping a
 * separate cursor.
 */
export interface WorldEventFeed {
	/**
	 * Drain whatever the world has done to this actor since the last drain,
	 * rendered one 🌍 line each. Returns `[]` while disconnected, on the priming
	 * call, and whenever nothing happened — the common case, so callers can
	 * append unconditionally.
	 */
	drainLines(): string[];
	/**
	 * The same forwarding builder `drainLines()` calls
	 * `diffAndAdvance()` on — exposed so hosts can inject it into
	 * `createPlayerFacingTools`'s `worldEvents.builder` option (the
	 * `communicate` reply window, and the `consequences` register every act
	 * tool takes from). This is a stable process-lifetime forwarder, not a cursor:
	 * it forwards each call to `deps.active()`'s CURRENT value, so every
	 * caller of `worldEvents.builder` stays correct across a reconnect without
	 * being rebound.
	 */
	readonly builder: WorldEventBuilder;
}

/**
 * Forwards builder operations to the active connection’s cursor. Rendered drains return no
 * lines when disconnected or when draining fails.
 */
export function createWorldEventFeed(deps: WorldEventFeedDeps): WorldEventFeed {
	// Hosts may bind this object once at activation, so
	// it must stay stable for the host's whole process lifetime. It holds
	// no cursor of its own — each entry point re-reads `deps.active()` and
	// delegates, returning `[]` while disconnected.
	const builder: WorldEventBuilder = {
		diffAndAdvance(): WorldEvent[] {
			return deps.active()?.diffAndAdvance() ?? [];
		},
		takeWhere(predicate: (event: WorldEvent) => boolean): WorldEvent[] {
			return deps.active()?.takeWhere(predicate) ?? [];
		},
	};

	return {
		drainLines(): string[] {
			try {
				return builder.diffAndAdvance().map(renderWorldEventLine);
			} catch {
				// A drain must never turn a working tool call into a failed one: the
				// events are a courtesy channel, the tool's own result is the contract.
				// A disconnect racing the drain is the expected case here.
				return [];
			}
		},
		builder,
	};
}
