import { Identity } from "spacetimedb";

type Element = { name: { some?: string } | string; algebraic_type: SqlType };
type SqlType = string | {
	Product?: { elements: Element[] };
	Sum?: { variants: Element[] };
	Array?: SqlType;
};

/** Publisher HTTP SQL reader. This never registers tables with the WebSocket client.
 * Integer literals retain their precision; products and sums use the row shapes
 * consumed by the SDK projectors. Requires JSON.parse reviver sources (Node 24).
 */
export function createPublisherSqlReader(args: {
	url: string;
	db: string;
	token: string;
	fetch?: typeof fetch;
}): (sql: string) => Promise<Record<string, unknown>[]> {
	if (!args.token) throw new Error("publisher SQL requires an authenticated token");
	const endpoint = new URL(args.url.replace(/^ws:/, "http:").replace(/^wss:/, "https:"));
	endpoint.pathname = `/v1/database/${encodeURIComponent(args.db)}/sql`;
	return async (sql) => {
		let response: Response;
		try {
			response = await (args.fetch ?? globalThis.fetch)(endpoint.toString(), {
				method: "POST",
				headers: { "Content-Type": "text/plain", Authorization: `Bearer ${args.token}` },
				body: sql,
				signal: AbortSignal.timeout(10_000),
			});
		} catch {
			throw new Error("publisher SQL transport failed");
		}
		if (!response.ok) throw new Error(`publisher SQL refused: HTTP ${response.status}`);
		try {
			const statements = JSON.parse(await response.text(), (_key, value, context?: { source: string }) => {
				if (typeof value !== "number" || Number.isSafeInteger(value)) return value;
				if (!context) throw new Error("lossless SQL requires JSON reviver sources");
				return /^-?\d+$/.test(context.source) ? BigInt(context.source) : value;
			}) as Array<{ schema: { elements: Element[] }; rows: unknown[][] }>;
			if (statements.length !== 1 || !Array.isArray(statements[0]?.rows) ||
				!Array.isArray(statements[0]?.schema?.elements)) throw new Error();
			const { schema, rows } = statements[0];
			return rows.map((row) => product(schema.elements, row));
		} catch {
			// Response bodies and transport causes may contain credentials. Do not echo them.
			throw new Error("invalid publisher SQL result");
		}
	};
}

function nameOf(element: Element): string {
	const name = typeof element.name === "string" ? element.name : element.name.some;
	if (name === undefined) throw new Error("unnamed SQL field");
	return name;
}

function product(elements: Element[], row: unknown): Record<string, unknown> {
	if (!Array.isArray(row) || row.length !== elements.length) throw new Error("invalid SQL product");
	return Object.fromEntries(elements.map((element, index) => [
		nameOf(element), decode(element.algebraic_type, row[index]),
	]));
}

function decode(type: SqlType, value: unknown): unknown {
	if (typeof type === "string") return value;
	if (type.Product) {
		const decoded = product(type.Product.elements, value);
		if ("__identity__" in decoded)
			return new Identity(BigInt(String(decoded.__identity__))).toHexString();
		return decoded;
	}
	if (type.Sum) {
		const variants = type.Sum.variants;
		const entries = value && typeof value === "object" && !Array.isArray(value)
			? Object.entries(value) : [];
		const tag = Array.isArray(value)
			? Number(value[0]) : variants.findIndex((v) => nameOf(v) === entries[0]?.[0]);
		const variant = variants[tag];
		if (!variant) throw new Error("invalid SQL sum");
		const name = nameOf(variant);
		const payload = Array.isArray(value) ? value[1] : entries[0]?.[1];
		if (name === "none") return undefined;
		if (name === "some") return decode(variant.algebraic_type, payload);
		return { tag: name, value: decode(variant.algebraic_type, payload) };
	}
	if (type.Array) {
		if (!Array.isArray(value)) throw new Error("invalid SQL array");
		return value.map((entry) => decode(type.Array as SqlType, entry));
	}
	return value;
}
