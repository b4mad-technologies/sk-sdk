// A served table with columns appended after the ones these bindings know:
// the real SpacetimeDB client decodes each row from its own slice, so the
// known columns read correctly and the tail is skipped (sk-jay0.7.440). This
// is the decode fact the connect-time shape check relies on when it reports
// trailing server columns as a diagnostic instead of refusing the world.

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DbConnection } from "@spellkave/bindings";
import { BinaryWriter, ConnectionId, Identity } from "spacetimedb";
import { describe, expect, it } from "vitest";

// The SDK's own WebSocket test adapter is not exported; load it from the
// installed package source so the frames are encoded by the SDK itself.
const sdkRoot = join(dirname(createRequire(import.meta.url).resolve("spacetimedb")), "..");
const { default: WebsocketTestAdapter } = await import(
	pathToFileURL(join(sdkRoot, "src", "sdk", "websocket_test_adapter.ts")).href
);

/** One schema_version row as a newer server sends it: version, then two appended columns. */
function servedRow(version: string, build: bigint, note: string): Uint8Array {
	const writer = new BinaryWriter(64);
	writer.writeString(version);
	writer.writeU64(build);
	writer.writeString(note);
	return writer.getBuffer().slice();
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("trailing served columns", () => {
	it("decode the known columns of every row and skip the appended ones", async () => {
		const ws = new WebsocketTestAdapter();
		const conn = DbConnection.builder()
			.withUri("ws://127.0.0.1:1")
			.withDatabaseName("trailing-columns")
			.withWSFn(ws.openWebSocket)
			.build();
		await flush();
		ws.acceptConnection();
		ws.sendToClient({
			tag: "InitialConnection",
			value: { identity: Identity.zero(), connectionId: ConnectionId.random(), token: "test-token" },
		});
		await flush();

		const applied = new Promise<void>((resolve, reject) => {
			conn.subscriptionBuilder().onApplied(() => resolve()).onError(() => reject(new Error("subscription failed")))
				.subscribe(["SELECT * FROM schema_version"]);
		});
		await flush();
		const subscribe = ws.outgoingMessages.find((m: { tag: string }) => m.tag === "Subscribe");
		expect(subscribe).toBeDefined();

		const first = servedRow("4.6.2", 7n, "appended");
		const second = servedRow("4.7.0", 8n, "");
		const rowsData = new Uint8Array(first.length + second.length);
		rowsData.set(first, 0);
		rowsData.set(second, first.length);
		ws.sendToClient({
			tag: "SubscribeApplied",
			value: {
				requestId: subscribe.value.requestId,
				querySetId: subscribe.value.querySetId,
				rows: {
					tables: [{
						table: "schema_version",
						rows: { sizeHint: { tag: "RowOffsets", value: [0n, BigInt(first.length)] }, rowsData },
					}],
				},
			},
		});
		await applied;

		const versions = [...conn.db.schemaVersion.iter()].map((row) => ({ ...row }));
		expect(versions).toEqual([{ version: "4.6.2" }, { version: "4.7.0" }]);
		conn.disconnect();
	});
});
