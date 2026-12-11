import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createPublisherSqlReader } from "../publisher-sql";

// Generated with SqlStmtResult<ProductValue> from the same pinned 2.16.3
// crates as POST /v1/database/<db>/sql. Generator and provenance are adjacent.
const wire = readFileSync(new URL("./fixtures/publisher-sql-2.16.3/response.json", import.meta.url), "utf8");
function reader(body: string, status = 200) {
	const fetch = vi.fn().mockResolvedValue(new Response(body, { status }));
	return { fetch, query: createPublisherSqlReader({ url: "wss://node.test", db: "world", token: "secret", fetch }) };
}

describe("publisher HTTP SQL", () => {
	it("decodes source-generated schema Options, numeric value sums, 0x Identity and exact integer literals", async () => {
		const { query, fetch } = reader(wire);
		expect(await query("SELECT * FROM raw_actor_identity")).toEqual([{
			entity_id: 18446744073709551615n,
			wide_id: 340282366920938463463374607431768211455n,
			signed_value: -9223372036854775808n,
			identity: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
			optional_id: 9007199254740993n, absent_id: undefined,
			visibility: { tag: "Internal", value: -9007199254740993n },
		}]);
		expect(fetch).toHaveBeenCalledWith("https://node.test/v1/database/world/sql", expect.objectContaining({
			method: "POST", body: "SELECT * FROM raw_actor_identity",
			headers: { "Content-Type": "text/plain", Authorization: "Bearer secret" },
		}));
	});

	it.each([
		["[]", "statement array"], ["{}", "statement array"],
		['[{"rows":[],"schema":{}}]', "schema/rows"], ["secret", "JSON parse"],
	])("reports the failed envelope step without echoing the body: %s", async (body, step) => {
		await expect(reader(body).query("SELECT * FROM raw_capability")).rejects.toThrow(step);
	});

	it.each(["field name", "sum tag", "identity", "integer", "product"])("keeps a safe %s diagnostic and row/field position", async (step) => {
		// Error fixtures use small integers so re-encoding cannot round boundary literals.
		const bad = JSON.parse(wire, (_key, value) => typeof value === "number" && !Number.isSafeInteger(value) ? 0 : value);
		if (step === "field name") bad[0].schema.elements[0].name = { none: [] };
		if (step === "sum tag") bad[0].rows[0][6] = [99, "secret"];
		if (step === "identity") bad[0].rows[0][3] = ["secret-bare-hex"];
		if (step === "integer") bad[0].rows[0][0] = "secret";
		if (step === "product") bad[0].rows[0] = ["secret"];
		const result = reader(JSON.stringify(bad)).query("SELECT * FROM raw_actor_identity");
		await expect(result).rejects.toThrow(`publisher SQL decode ${step} failed at row[0]`);
		await expect(result).rejects.not.toThrow("secret");
	});

	it("does not leak a refusal body or transport cause", async () => {
		await expect(reader("secret", 403).query("SELECT * FROM raw_capability")).rejects.toThrow("publisher SQL refused: HTTP 403");
		const fetch = vi.fn().mockRejectedValue(new Error("secret"));
		const query = createPublisherSqlReader({ url: "http://node.test", db: "world", token: "secret", fetch });
		await expect(query("SELECT * FROM raw_capability")).rejects.toThrow("publisher SQL transport failed");
	});

	it("resolves the SQL route the way the client resolves its websocket route", async () => {
		const empty = '[{"schema":{"elements":[]},"rows":[]}]';
		const cases: Array<[string, string]> = [
			["http://node.test", "http://node.test/v1/database/world/sql"],
			["wss://node.test/", "https://node.test/v1/database/world/sql"],
			["https://node.test/tenant/", "https://node.test/tenant/v1/database/world/sql"],
			// Without a trailing slash the last segment is replaced, as for `v1/database/<db>/subscribe`.
			["https://node.test/tenant", "https://node.test/v1/database/world/sql"],
		];
		for (const [url, expected] of cases) {
			const fetch = vi.fn().mockResolvedValue(new Response(empty, { status: 200 }));
			await createPublisherSqlReader({ url, db: "world", token: "secret", fetch })("SELECT 1");
			expect(fetch.mock.calls[0]?.[0], url).toBe(expected);
			const ws = new URL("v1/database/world/subscribe", new URL(url));
			expect(new URL(expected).pathname.replace(/sql$/, "subscribe"), url).toBe(ws.pathname);
		}
	});

	it("reports the statement's columns even when no row comes back", async () => {
		const body = '[{"schema":{"elements":[{"name":{"some":"wrong"},"algebraic_type":{"String":[]}}]},"rows":[]}]';
		const rows = await reader(body).query("SELECT * FROM raw_manifest_authored_entity");
		expect(rows).toEqual([]);
		expect(rows.columns).toEqual(["wrong"]);
	});
});
