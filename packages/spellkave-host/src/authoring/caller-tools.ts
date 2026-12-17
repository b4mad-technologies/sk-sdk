/** Hosted composition uses only this session's authenticated connection. */
import {
	createActorClient,
	publicReaders,
	enqueueAndWaitManifestApply,
	snapshotDb,
	subscribeLiveManifestApplyWait,
	invokeLiveReducer,
	manifestApplyHandles,
	readLiveRows,
} from "@spellkave/world-client";
import {
	type AuthorToolContext,
	composeExplorationPort,
} from "@spellkave/author-tools";
import { toolContractsForAuthority } from "@spellkave/tool-contracts";
import {
	playerArgumentRefusal,
	type SpellkaveToolContext,
} from "@spellkave/play-tools";
import type { BoundTool } from "@spellkave/tool-contracts/runtime";
import type { TSchema } from "typebox";
import { Check } from "typebox/value";
import { OperationError, ToolArgumentValidationError, toolArgumentIssues, type OperationContextBase, type OperationInvocationOptions } from "@spellkave/tool-contracts/operation";
import { bindCallerOperations, type CallerOperationPorts } from "./session-operation-tools.ts";
import { createScopedInstanceRead } from "@spellkave/world-manifest";
import {
	callerToolAuthority,
	createActingContextSelector,
} from "../acting-context";
import type { ToolResult } from "../player-tools/tool-registry";
import type { LiveSession } from "../session";
import { createLiveApplysetPort } from "./live-applyset-port";
import { createLiveAuthorTarget } from "./live-author-target";
import { createLiveCanIPort } from "./live-can-i-port";
import { createLiveExplorationPort } from "./live-exploration-port";
import { createSessionScratch, type SessionScratch } from "./session-scratch";
import { createLiveGrantsPort } from "./live-grants-port";
import { createLiveScenesPort } from "./live-scenes-port";
import { createLiveScopedSnapshotPort } from "./live-scoped-instance-port";

/**
 * Builds caller-scoped player and author tools on one live session. The returned roster and
 * each invocation recheck current authority; close releases the scoped author snapshot port.
 */
function createCallerTools(
	live: LiveSession, playerContext: SpellkaveToolContext,
	bind: (ports: CallerOperationPorts) => readonly BoundTool<TSchema, unknown>[],
	validate?: (tool: Pick<BoundTool<TSchema, unknown>, "name" | "parameters">, args: unknown) => void,
	scratch: SessionScratch = createSessionScratch(),
	onFinding?: AuthorToolContext["onFinding"],
) {
	const session = live.session;
	const selector = createActingContextSelector(session, { boundBodyId: live.actorId });
	// Ordinary views are caller-filtered; the authored operator mapping is
	// publisher-only and must not enter the caller tool projection.
	const callerDb = new Proxy(snapshotDb(session), {
		get: (db, name, receiver) =>
			name === "operator_manifest_authored_entity" || name === "operatorManifestAuthoredEntity"
				? undefined
				: Reflect.get(db, name, receiver),
	});
	const scoped = createLiveScopedSnapshotPort({ session, world: live.binding });
	let waitReady: Promise<void> | undefined;
	const apply = async (toml: string) => {
		waitReady ??= subscribeLiveManifestApplyWait(session.conn);
		await waitReady;
		const result = await enqueueAndWaitManifestApply({
			...manifestApplyHandles(session.conn),
			onUpdate: live.onUpdate,
			enqueue: () => invokeLiveReducer(session.conn, "rApplyManifestDelta", { toml }),
		});
		return result;
	};
	const applysetBackend = createLiveApplysetPort({
		world: live.binding,
		session,
		rootPathFor: (path) => path,
		scopedSnapshot: scoped,
	});
	const applyset: typeof applysetBackend = {
		...applysetBackend,
		applyBundle: async (call) => {
			waitReady ??= subscribeLiveManifestApplyWait(session.conn);
			await waitReady;
			return applysetBackend.applyBundle(call);
		},
	};
	// Live through this session's caller-scoped views, and the session scratch. A local
	// target needs file access this session does not have, so that source is not served.
	const liveExploration = createLiveExplorationPort({
		session,
		world: live.binding,
		callerScoped: true,
	});
	const author: AuthorToolContext = {
		publicReaders: createPublicReaderPort(live.binding),
		workspace: scratch.workspace,
		exploration: composeExplorationPort({
			live: liveExploration,
			workspace: scratch.exploration,
		}),
		applyDelta: apply,
		applyset,
		...(onFinding === undefined ? {} : { onFinding }),
		canI: createLiveCanIPort({
			conn: session.conn as never,
			db: () => ({}),
			resolveAuthoredEntity: async (key) => {
				const captured = await scoped.read();
				for (const row of captured.snapshot.manifest_authored_entity?.iter() ?? []) {
					if (row.manifestKey === key || String(row.manifestKey).endsWith(`:${key}`))
						return String(row.entityId);
				}
				return null;
			},
		}),
		readInstance: createScopedInstanceRead(scoped),
		scenes: createLiveScenesPort({
			session: () => session,
			endpoint: () => `${live.binding.url}/${live.binding.db}`,
			apply,
		}),
		grants: createLiveGrantsPort({
			session: () => session,
			endpoint: () => `${live.binding.url}/${live.binding.db}`,
			apply,
		}),
		target: createLiveAuthorTarget({
			db: () => callerDb,
			readsAsPublisher: () => false,
			readsAsWorldAdmin: () => session.readsAsWorldAdmin,
			scopedSnapshot: scoped,
			applyDelta: apply,
		}),
	};
	const actorClients = new Map<string, ReturnType<typeof createActorClient>>();
	const actorClient = (bodyId: string) => {
		let client = actorClients.get(bodyId);
		if (!client) {
			client = createActorClient(session, bodyId, { successOnProvenance: true });
			actorClients.set(bodyId, client);
		}
		return client;
	};
	let invocationBody: string | undefined;
	const context: SpellkaveToolContext = {
		...playerContext,
		db: () => callerDb,
		act: {
			actorId: () => invocationBody ?? selector.resolve().bodyId,
			actorClient: () => actorClient(invocationBody ?? selector.resolve().bodyId),
		},
	};
	const ports = [
		"publicReaders",
		"canI",
		"actingContext",
		"control",
		"paceTime",
		"applyDelta",
		"applyset",
		"readInstance",
		"grants",
		"scenes",
	];
	const bound = bind({
		player: context, author, pace: { connection: session.conn },
		acting: { authority: () => callerToolAuthority(session, live.actorId), selector: () => selector },
	});
	function tools() {
		const contracts = toolContractsForAuthority(callerToolAuthority(session, live.actorId), ports);
		return contracts.flatMap((contract) => {
			const tool = bound.find((candidate) => candidate.name === contract.name);
			if (!tool) return [];
			return [
				{
					...tool,
					execute: async (id: string, args: never, options?: OperationInvocationOptions) => {
						if (
							!toolContractsForAuthority(callerToolAuthority(session, live.actorId), ports).some(
								(row) => row.name === tool.name,
							)
						)
							throw new Error(
								"authority_unavailable: current authority no longer offers this tool",
							);
						validate?.(tool, args);
						if (tool.name === "spellkave_manipulate") {
							const action = (args as { action_id: string }).action_id;

							const outcomeIds = new Set(
								readLiveRows(session.conn, "outcomeTemplate")
									.filter((row) => row.manipulationActionId === action)
									.map((row) => row.outcomeTemplateId),
							);
							// A custom action may have several authored providers. Discovery is a
							// superset; never let arbitrary catalog iteration pick a provider.
							const capabilities = readLiveRows(session.conn, "affordanceTemplate")
								.filter(
									(row) =>
										outcomeIds.has(row.outcomeTemplateId) &&
										row.capabilityId.startsWith("frontier."),
								)
								.map((row) => row.capabilityId);
							const choice = selector.resolve(capabilities.length ? capabilities : undefined);
							// The daemon serializes invocations. Keep the same event/provenance
							// executor while selecting this call's eligible acting body.
							invocationBody = choice.bodyId;
							try {
								const result = await tool.execute(id, args, options);
								if (
									!result ||
									typeof result !== "object" ||
									!("content" in result) ||
									!Array.isArray(result.content)
								)
									throw new Error("invalid tool result envelope");
								return result as ToolResult<unknown>;
							} finally {
								invocationBody = undefined;
							}
						}
						if (
							tool.name === "spellkave_move" &&
							(args as { as_body_id?: string }).as_body_id === undefined &&
							selector.resolve().kind !== "character"
						)
							throw new Error(
								"presence_movement_unavailable: select a character or consent-checked as_body_id",
							);
						// Author registries erase their result type at the heterogeneous boundary.
						// Check the shared result envelope before crossing the IPC boundary.
						const result = await tool.execute(id, args, options);
						if (
							result === null ||
							typeof result !== "object" ||
							!("content" in result) ||
							!Array.isArray(result.content)
						)
							throw new Error("invalid tool result envelope");
						return result as ToolResult<unknown>;
					},
				},
			];
		});
	}
	return {
		tools,
		close: () => {
			scoped.close();
			liveExploration.close();
		},
	};
}


/**
 * Native operation delivery over one held caller session. The host supplies real
 * side-effect/config/cancellation ports; this factory never opens a connection.
 * Tool envelopes and agent malformed_args receipts retain their delivery shapes.
 */
export function createCallerSessionOperationTools(
	live: LiveSession, playerContext: SpellkaveToolContext, invocation: OperationContextBase,
	/** Session-owned author scratch that outlives this binding (e.g. across a lease renewal). */
	scratch?: SessionScratch,
	/** The host's local findings port, e.g. `createAuthorFindingRecorder` from `@spellkave/host/node`. */
	onFinding?: AuthorToolContext["onFinding"],
) {
	const lifetime = new AbortController();
	const signal = AbortSignal.any([invocation.signal, live.world.signal, lifetime.signal]);
	const binding = createCallerTools(live, playerContext, ports => bindCallerOperations(ports,
		{ url: live.binding.url, db: live.binding.db, profile: undefined }, { ...invocation, signal }), (tool, args) => {
		if (signal.aborted) throw new OperationError("aborted", "Session operation binding closed.");
		// Validate before acting-body selection reads arguments. The daemon's
		// existing bad_request frame guard remains outside this delivery API.
		if (!Check(tool.parameters, args)) throw new ToolArgumentValidationError(tool.name,
			toolArgumentIssues(tool.parameters, args));
	}, scratch, onFinding);
	return {
		close() { lifetime.abort(); binding.close(); },
		tools: () => binding.tools().map(tool => ({
			...tool,
			async execute(id: string, args: never, options?: OperationInvocationOptions) {
				try {
					return await tool.execute(id, args, options);
				} catch (error) {
					const refusal = playerArgumentRefusal(tool.name, error);
					if (refusal) return refusal;
					throw error;
				}
			},
		})),
	};
}

/** Bind public observation to a world address independently of game sessions. */
export function createPublicReaderPort({ url, db }: { url: string; db: string }): NonNullable<AuthorToolContext["publicReaders"]> {
	return () => publicReaders({ url, db });
}
