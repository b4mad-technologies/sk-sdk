// Contract-derived rows and injected transport; no server or recordings.
import type { SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows, type FixtureRow } from "@spellkave/world-client/testing";
import { afterEach, expect, it, vi } from "vitest";
import { openWorldBinding } from "../world-binding";
import { createWorldAuthorManifestPort, createWorldDisclosurePort } from "../world-author-ports";

afterEach(() => vi.useRealTimers());

async function owner(publisher = false, exportAvailable = true) {
	const exports: FixtureRow<"manifest_export_result">[] = [];
	const session = {
		ready: Promise.resolve(), authenticatedIdentity: { toHexString: () => "a".repeat(64) },
		readsAsPublisher: publisher, grantProtocolSupported: true, exportViewSubscribed: exportAvailable,
		disconnect: vi.fn(), conn: {
			db: snapshotDbFromRows({
				world_time: [{ tick: 7n }], manifest_export_result: exports,
				actor: [{ actorId: 1n, currentBody: 10n }, { actorId: 2n, currentBody: 20n }],
				actor_identity: [{ actorId: 1n, identity: { toString: () => "b".repeat(64), toHexString: () => "b".repeat(64) } as FixtureRow<"actor_identity">["identity"] }],
			}),
			reducers: { rExportManifest: vi.fn(async (_args: { bundleId: string }) => {}) },
		},
	};
	const world = await openWorldBinding({ url: "http://fixture.invalid", db: "world" }, {
		token: "explicit", leaseExpiresAt: Date.now() + 60_000,
		connectFn: async () => session as unknown as SpellkaveSession,
	});
	return { world, session, exports };
}

it("waits for the requested bundle's fresh export row and preserves the public row shape", async () => {
	vi.useFakeTimers();
	const h = await owner();
	try {
		h.exports.push({ bundleId: "fixture", requestedAtTick: 6n, manifestJson: "stale" });
		const port = createWorldAuthorManifestPort(h.world);
		let settled = false;
		const result = port.exportManifest("fixture").then((value) => { settled = true; return value; });
		await vi.advanceTimersByTimeAsync(10);
		expect(settled).toBe(false);
		h.exports.splice(0, 1, { bundleId: "fixture", requestedAtTick: 7n, manifestJson: "{}", status: "ok", rowCount: 3n, diagnostics: "[]" });
		await vi.advanceTimersByTimeAsync(10);
		await expect(result).resolves.toEqual({ bundleId: "fixture", manifestJson: "{}", status: "ok", rowCount: 3, diagnostics: "[]" });
		expect(h.session.conn.reducers.rExportManifest).toHaveBeenCalledExactlyOnceWith({ bundleId: "fixture" });
	} finally { h.world.close(); }
});

it("does not dispatch export when the module lacks its view", async () => {
	const h = await owner(false, false);
	try {
		await expect(createWorldAuthorManifestPort(h.world).exportManifest("fixture")).rejects.toThrow("manifest export is not available");
		expect(h.session.conn.reducers.rExportManifest).not.toHaveBeenCalled();
	} finally { h.world.close(); }
});

it("uses caller-filtered bindings and never asks for private publisher identities", async () => {
	const h = await owner();
	try {
		const publisherIdentities = vi.fn(() => []);
		const port = createWorldDisclosurePort(h.world, { publisherIdentities });
		expect(port.identitiesForPresence("10")).toEqual(["b".repeat(64)]);
		expect(port.identitiesForPresence("20")).toEqual([]);
		expect(publisherIdentities).not.toHaveBeenCalled();
		h.world.close();
		expect(() => port.identitiesForPresence("10")).toThrow("Session is closed");
	} finally { h.world.close(); }
});

it("keeps publisher inspection failure unavailable and filters supplied identities by body", async () => {
	const h = await owner(true);
	try {
		const publisherIdentities = vi.fn(() => [
			{ actorId: 1n, identity: "0xAB" }, { actorId: 2n, identity: "0xCD" },
		]);
		const unavailable = createWorldDisclosurePort(h.world, { publisherIdentities, publisherInspectionError: "publisher inspection unavailable: fixture" });
		expect(() => unavailable.identitiesForPresence("10")).toThrow("publisher inspection unavailable: fixture");
		expect(publisherIdentities).not.toHaveBeenCalled();
		const available = createWorldDisclosurePort(h.world, { publisherIdentities });
		expect(available.identitiesForPresence("10")).toEqual(["ab"]);
	} finally { h.world.close(); }
});
