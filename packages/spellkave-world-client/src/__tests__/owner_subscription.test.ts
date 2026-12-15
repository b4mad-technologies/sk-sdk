import { afterEach, describe, expect, it, vi } from "vitest";

const STRICT_REDUCERS = [
	"r_manipulate",
	"r_move",
	"r_sense",
	"r_session_close",
	"r_session_move",
	"r_session_open",
];

type Applied = () => void;

let onConnect: ((conn: unknown, identity: string, token: string) => void) | undefined;
let onConnectError: ((ctx: unknown, err: Error) => void) | undefined;
let onDisconnect: ((ctx: unknown, err?: Error) => void) | undefined;
let ownerApplied: Applied | undefined;
const subscriptionOnError: Array<(ctx: unknown, err?: unknown) => void> = [];
const reducerCalls: string[] = [];
const subscriptionQueries: string[][] = [];
let ownerIdentity = "publisher";
let assignedOwners: unknown[] = [];
let holdReaderApply = false;
let holdConnect = false;
let failBeforeConnect = false;

vi.mock("@spellkave/bindings", () => {
	const subscriptionBuilder = {
		onApplied: (callback: Applied) => {
			ownerApplied = callback;
			return subscriptionBuilder;
		},
		onError: (callback: (ctx: unknown, err?: unknown) => void) => {
			subscriptionOnError.push(callback);
			return subscriptionBuilder;
		},
		subscribe: (queries: string[]) => {
			subscriptionQueries.push(queries);
			if (!holdReaderApply) ownerApplied?.();
			return { unsubscribe: () => {} };
		},
	};
	const conn = {
		db: {
			worldOwner: { iter: () => assignedOwners },
			config: {
				iter: () => [{ operatorIdentity: ownerIdentity }],
			},
		},
		subscriptionBuilder: () => subscriptionBuilder,
		disconnect: () => {
			onDisconnect?.(undefined, new Error("socket closed"));
		},
		reducers: {
			rMove: () => {
				reducerCalls.push("rMove");
			},
		},
	};
	const builder = {
		withUri: () => builder,
		withCompression: () => builder,
		withDatabaseName: () => builder,
		withToken: () => builder,
		onConnect: (callback: typeof onConnect) => {
			onConnect = callback;
			return builder;
		},
		onConnectError: (callback: typeof onConnectError) => {
			onConnectError = callback;
			return builder;
		},
		onDisconnect: (callback: typeof onDisconnect) => {
			onDisconnect = callback;
			return builder;
		},
		build: () => {
			if (failBeforeConnect) {
				onConnectError?.(undefined, new Error("connect failed"));
				return conn;
			}
			if (holdConnect) return conn;
			onConnect?.(conn, "publisher", "token");
			return conn;
		},
	};
	return {
		DbConnection: { builder: () => builder },
		STRICT_REDUCERS: [
			"r_manipulate",
			"r_move",
			"r_sense",
			"r_session_close",
			"r_session_move",
			"r_session_open",
		],
	};
});

import { buildSubscribeSet, connect, type ReaderManifest, STRICT_TABLES } from "../connection";
import { servedSchema } from "./served_schema_fixture";

function schema() {
	return servedSchema(STRICT_TABLES, STRICT_REDUCERS);
}

const callbacks = { onError: () => {}, onDisconnect: () => {}, onUpdate: () => {} };

afterEach(() => {
	subscriptionQueries.length = 0;
	ownerIdentity = "publisher";
	assignedOwners = [];
	holdReaderApply = false;
	holdConnect = false;
	failBeforeConnect = false;
	subscriptionOnError.length = 0;
	reducerCalls.length = 0;
	onDisconnect = undefined;
	onConnectError = undefined;
});

async function connectAs(identity = "publisher") {
	ownerIdentity = identity;
	globalThis.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: () => Promise.resolve(schema()),
	}) as unknown as typeof fetch;
	return connect(
		{
			url: "http://127.0.0.1:3000",
			db: "spellkave-dev",
			token: null,
			connectedActorId: "actor",
		},
		callbacks,
	);
}

describe("initial subscription readiness", () => {
	// keep(K2): inject a socket close before authentication completes.
	it("rejects a socket close before onConnect", async () => {
		holdConnect = true;
		const session = await connectAs();
		const rejected = vi.fn();
		session.ready.catch(rejected);
		const error = new Error("socket closed before connect");
		onDisconnect?.(undefined, error);
		await Promise.resolve();
		expect(rejected).toHaveBeenCalledWith(error);
	});

	// keep(K2): inject transport loss before the initial subscription applies.
	it.each([
		undefined,
		new Error("socket closed before hydration"),
	])("rejects a pending reader wait on socket disconnect (%s)", async (error) => {
		holdReaderApply = true;
		const session = await connectAs();
		const resolved = vi.fn();
		const rejected = vi.fn();
		session.ready.then(resolved, rejected);
		onDisconnect?.(undefined, error);
		await Promise.resolve();
		expect(resolved).not.toHaveBeenCalled();
		expect(rejected).toHaveBeenCalledOnce();
		if (error) expect(rejected).toHaveBeenCalledWith(error);
		else
			expect(rejected.mock.calls[0]?.[0]?.message).toMatch(
				/connection ended.*initial subscription/,
			);
	});

	// keep(K2): hold subscription hydration while the caller disconnects.
	it("rejects a pending reader wait on explicit disconnect", async () => {
		holdReaderApply = true;
		const session = await connectAs();
		const rejected = vi.fn();
		session.ready.catch(rejected);
		session.disconnect();
		await Promise.resolve();
		expect(rejected).toHaveBeenCalledOnce();
		expect(rejected.mock.calls[0]?.[0]?.message).toMatch(/connection ended.*initial subscription/);
	});

	// keep(K2): inject transport loss after hydration to protect the settled wait.
	it("keeps an already hydrated reader wait resolved after disconnect", async () => {
		const session = await connectAs();
		await session.ready;
		onDisconnect?.(undefined, new Error("socket closed after hydration"));
		await expect(session.ready).resolves.toBeUndefined();
	});
});

describe("publisher connections", () => {
	it.each(["publisher", "player"])("opens only the reader subscription for %s", async (identity) => {
		const session = await connectAs(identity);
		await session.ready;
		expect(session.readsAsPublisher).toBe(identity === "publisher");
		expect(subscriptionQueries).toHaveLength(1);
		expect(subscriptionQueries.flat().some((query) => /\braw_/.test(query))).toBe(false);
	});
});

// JavaScript callers can bypass the TableName type. Private names still cannot subscribe.
it("filters every raw table from reader profiles", () => {
	const manifests = [{ requiredTables: ["raw_entity_containment", "raw_future_table", "actor"] }] as unknown as ReaderManifest[];
	expect(buildSubscribeSet(manifests)).toContain("actor");
	expect(buildSubscribeSet(manifests).some((name) => name.startsWith("raw_"))).toBe(false);
});


describe("world admin identity", () => {
	it.each([
		["publisher", [], true],
		["other", [{ identity: "publisher" }], true],
		["other", [{ identity: { toHexString: () => "0xPUBLISHER" } }], true],
		["other", [{ identity: "someone-else" }], false],
		["other", [], false],
	])("derives admin independently of publisher (%s, %j)", async (publisher, owners, expected) => {
		assignedOwners = owners;
		const session = await connectAs(publisher);
		await session.ready;
		expect(session.readsAsPublisher).toBe(publisher === "publisher");
		expect(session.readsAsWorldAdmin).toBe(expected);
		expect(subscriptionQueries.flat()).toContain("SELECT * FROM world_owner");
		if (publisher !== "publisher") {
			assignedOwners = [];
			expect(session.readsAsWorldAdmin).toBe(false);
		}
	});
	it("does not report admin before hydration", async () => {
		holdReaderApply = true;
		assignedOwners = [{ identity: "publisher" }];
		const session = await connectAs();
		expect(session.readsAsWorldAdmin).toBe(false);
		ownerApplied?.();
		await session.ready;
		expect(session.readsAsWorldAdmin).toBe(true);
	});
});
