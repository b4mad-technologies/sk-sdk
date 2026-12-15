import { reportConnectionDiagnostic } from "../node/connection-diagnostics.ts";
/** Concrete lifecycle composition; canonical tool logic stays in the host adapters. */
import { liveReducerPorts, snapshotDb } from "@spellkave/world-client";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";
import { createOwnerInstanceRead, createScopedInstanceRead, readPublisherSnapshot } from "@spellkave/world-manifest";
import { openSession } from "../session.ts";
import { openWorldAuthorBinding, createWorldAuthorManifestPort } from "../world-author-ports.ts";
import { observeWorldManifestApply } from "../world-manifest.ts";
import { createWorldPublisherSqlReader } from "../world-publisher.ts";
import { createLiveScopedSnapshotPort } from "../authoring/live-scoped-instance-port.ts";
import { createLiveAuthorTarget } from "../authoring/live-author-target.ts";
import { createLiveExplorationPort } from "../authoring/live-exploration-port.ts";
import { createSessionScratch, type SessionScratch } from "../authoring/session-scratch.ts";
import { composeExplorationPort, type ExplorationPort } from "@spellkave/author-tools";
import { createLiveCanIPort } from "../authoring/live-can-i-port.ts";
import { localCredentialLeaseDeadline } from "../node/local-credential.ts";
import { createAuthorFindingRecorder } from "../node/author-findings.ts";
import { createCallerPiTools, createLocalPublisherPiTools, type CallerPiApi, type CallerPiOptions } from "./index.ts";
import { credentialDeadline, credentialExpiry } from "../world-binding.ts";
import { createRenewablePiConnection, PiConnectionError, type PiTransport } from "./renewable-connection.ts";
export type { PiConnection } from "./renewable-connection.ts";
import { type PiProfile, type PiRole, SeatUnavailable, WorldOwnerRequired } from "./profile.ts";

export interface PiConnectionOptions {
	role: PiRole;
	profile: PiProfile;
	owner?: boolean;
	/** Deprecated alias of owner, removed next release. */
	localPublisher?: boolean;
	signal: AbortSignal;
	measure?: CallerPiOptions["measure"];
}
export async function openPiConnection(pi: CallerPiApi, options: PiConnectionOptions) {
	// Author scratch belongs to the Pi session, not a particular transport lease.
	const scratch = createSessionScratch();
	// So are its findings: one local log, whichever lease records them.
	const onFinding = createAuthorFindingRecorder({ surface: options.owner || options.localPublisher ? "pi-local-publisher" : "pi-caller" });
	let call = 0;
	const measure: CallerPiOptions["measure"] = options.measure
		? row => options.measure!({ ...row, call: ++call }) : undefined;
	return createRenewablePiConnection(pi, options.signal, api => openPiTransport(api, { ...options, measure }, scratch, onFinding));
}

async function openPiTransport(pi: CallerPiApi, options: PiConnectionOptions, scratch: SessionScratch,
	onFinding: ReturnType<typeof createAuthorFindingRecorder>): Promise<PiTransport> {
	const { profile, signal, role, measure } = options;
	const target = { url: profile.url, db: profile.db };
	const host = createNodeOperationHost(process.env, process.cwd());
	// Pi invocations do not own the user's terminal, even when Pi itself has one.
	delete host.runInteractive;
	const invocation = { host, config: {}, signal };
	const expiry = credentialExpiry(profile.token);
	if (expiry !== undefined && expiry <= Date.now()) throw new PiConnectionError("credential_expired");
	const deps = { token: profile.token, leaseExpiresAt: localCredentialLeaseDeadline(profile.token), readyTimeoutMs: 20_000, onDiagnostic: reportConnectionDiagnostic };
	const lease = { expiresAt: credentialDeadline(profile.token, deps.leaseExpiresAt), renewable: expiry === undefined };
	if (options.owner || options.localPublisher) {
		if (role !== "AUTHOR") throw new Error("Owner mode is only available to dm.");
		const world = await openWorldAuthorBinding(target, deps);
		let exploration: ReturnType<typeof createLiveExplorationPort> | undefined;
		let scoped: ReturnType<typeof createLiveScopedSnapshotPort> | undefined;
		const abort = () => world.close();
		signal.addEventListener("abort", abort, { once: true });
		try {
			signal.throwIfAborted();
			if (world.session.readsAsWorldAdmin !== true)
				throw new WorldOwnerRequired();
			await observeWorldManifestApply(world);
			const ports = createWorldAuthorManifestPort(world);
			// Admin authority does not imply publisher SQL access. Owners keep scoped reads.
			const sql = world.session.readsAsPublisher
				? createWorldPublisherSqlReader(world, { ...target, token: profile.token }) : undefined;
			let snapshot = sql ? await readPublisherSnapshot(sql) : {};
			const refresh = async () => { if (sql) snapshot = await readPublisherSnapshot(sql); };
			scoped = sql ? undefined : createLiveScopedSnapshotPort({ session: () => world.session, world: target });
			const read = scoped ? createScopedInstanceRead(scoped)
				: createOwnerInstanceRead({ snapshot: () => snapshot, worldTick: () => world.session.currentWorldTick(), readsAsPublisher: true });
			exploration = createLiveExplorationPort({ session: () => world.session, world: target,
				...(sql ? { publisher: { snapshot: () => snapshot, query: sql } } : {}) });
			// Each live explore reads current instances, like its catalog and place queries.
			const freshLive = (port: ExplorationPort): ExplorationPort => ({
				get readsAsPublisher() { return port.readsAsPublisher; },
				snapshot: async source => { await refresh(); return port.snapshot(source); },
			});
			const adapter = createLocalPublisherPiTools(pi, { enabled: true, world, invocation, measure, author: {
				workspace: scratch.workspace, onFinding,
				target: createLiveAuthorTarget({ db: () => world.snapshot(), readsAsPublisher: () => world.session.readsAsPublisher,
					readsAsWorldAdmin: () => world.session.readsAsWorldAdmin,
					applyDelta: async toml => { const result = await ports.applyDelta(toml); await refresh(); return result; } }),
				db: () => world.snapshot(), exportManifest: ports.exportManifest,
				readInstance: { get: async input => { await refresh(); return read.get(input); }, describe: async input => { await refresh(); return read.describe(input); } },
				exploration: composeExplorationPort({ live: freshLive(exploration), workspace: scratch.exploration }), canI: createLiveCanIPort({ conn: world.session.conn as never, db: () => world.snapshot() }),
			} });
			return { ...lease, refresh: adapter.refresh, close() { adapter.close(); exploration?.close(); scoped?.close(); signal.removeEventListener("abort", abort); world.close(); } };
		} catch (error) { exploration?.close(); scoped?.close(); signal.removeEventListener("abort", abort); world.close(); throw error; }
	}
	if (!profile.actorId || profile.actorId === "0") {
		if (role === "PLAYER") throw new SeatUnavailable(profile.profileName);
		throw new Error("Caller dm needs an existing author presence.");
	}
	const live = await openSession({ ...target, actorId: profile.actorId, identity: "pi-caller" }, {
		...deps, authorityTools: true, factualContextTimeoutMs: 20_000,
	}).catch(error => {
		if (role === "PLAYER" && error instanceof Error && "phase" in error && error.phase === "resolve_actor")
			throw new SeatUnavailable(profile.profileName);
		throw error;
	});
	const abort = () => live.close();
	signal.addEventListener("abort", abort, { once: true });
	try {
		signal.throwIfAborted();
		const adapter = createCallerPiTools(pi, { live, role, invocation, measure, scratch, onFinding, playerContext: {
			controlReducers: liveReducerPorts(live.session.conn), db: () => snapshotDb(live.session),
			act: { actorId: () => live.actorId, actorClient: () => live.actorClient },
			worldEvents: { builder: live.session.worldEvents, replyDelivery: "bundled", replyWindowCapMs: 8_000,
				onUpdate: fn => live.onUpdate(fn), replySignal: signal, estimator: live.session.estimator },
		} });
		return { ...lease, refresh: adapter.refresh, close() { adapter.close(); signal.removeEventListener("abort", abort); live.close(); } };
	} catch (error) { signal.removeEventListener("abort", abort); live.close(); throw error; }
}
