import { describe, expect, it, vi } from "vitest";
import { createPublisherSqlReader } from "../publisher-sql";

const element = (name: string, algebraic_type: unknown) => ({ name: { some: name }, algebraic_type });
const unit = { Product: { elements: [] } };
const sum = { Sum: { variants: [element("Public", unit), element("Internal", unit)] } };
const value = { Sum: { variants: [element("Int", "I64"), element("Text", "String")] } };

function reader(text: string, status = 200) {
	const fetch = vi.fn().mockResolvedValue(new Response(text, { status }));
	return { fetch, query: createPublisherSqlReader({ url: "wss://node.test", db: "world", token: "secret", fetch }) };
}

describe("publisher HTTP SQL", () => {
	it("reads private rows over HTTP with exact integer IDs and decoded SATS sums/products", async () => {
		const schema = { elements: [
			element("entity_id", "U64"), element("visibility", sum), element("value", value),
			element("identity", { Product: { elements: [element("__identity__", "U256")] } }),
		] };
		const { query, fetch } = reader(`[{"schema":${JSON.stringify(schema)},"rows":[[9007199254740993,[1,[]],[0,-9007199254740993],[1]]]}]`);
		expect(await query("SELECT * FROM raw_object_state")).toEqual([{
			entity_id: 9007199254740993n,
			visibility: { tag: "Internal", value: {} },
			value: { tag: "Int", value: -9007199254740993n },
			identity: "0".repeat(63) + "1",
		}]);
		expect(fetch).toHaveBeenCalledWith("https://node.test/v1/database/world/sql", expect.objectContaining({
			method: "POST", body: "SELECT * FROM raw_object_state",
			headers: { "Content-Type": "text/plain", Authorization: "Bearer secret" },
		}));
	});

	it.each(["[]", "{}", '[{"rows":[[1]],"schema":{"elements":[]}}]', "secret"])("rejects malformed data without echoing it: %s", async (body) => {
		await expect(reader(body).query("SELECT * FROM raw_capability")).rejects.toThrow("invalid publisher SQL result");
	});

	it("does not leak a refusal body or transport cause", async () => {
		await expect(reader("secret", 403).query("SELECT * FROM raw_capability")).rejects.toThrow("publisher SQL refused: HTTP 403");
		const fetch = vi.fn().mockRejectedValue(new Error("secret"));
		const query = createPublisherSqlReader({ url: "http://node.test", db: "world", token: "secret", fetch });
		await expect(query("SELECT * FROM raw_capability")).rejects.toThrow("publisher SQL transport failed");
	});
});
