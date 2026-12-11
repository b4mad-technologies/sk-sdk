import { Identity } from "spacetimedb";

type Element = { name: { some?: string; none?: unknown }; algebraic_type: SqlType };
type SqlType = {
	Product?: { elements: Element[] };
	Sum?: { variants: Element[] };
	Array?: SqlType;
	[scalar: string]: unknown;
};

class DecodeFailure extends Error {
	constructor(readonly step: string, readonly path: string) {
		super(`publisher SQL decode ${step} failed at ${path}`);
	}
}

/** Decoded rows of one statement. `columns` (not enumerable) names the statement's
 * schema columns in order, so a caller can check the shape even when no row came back. */
export type PublisherSqlRows = Record<string, unknown>[] & { readonly columns: readonly string[] };

/** Publisher HTTP SQL reader; never registers WebSocket tables.
 * The endpoint resolves `v1/database/<db>/sql` against the world URL the same way the
 * client resolves its websocket `v1/database/<db>/subscribe`, so both reach one world:
 * `https://host/tenant/` keeps its `/tenant/` prefix; like the websocket URL, a base
 * without a trailing slash loses its last path segment.
 * Wire contract (pinned 2.16.3): crates/client-api/src/routes/database.rs::sql
 * returns Json<Vec<SqlStmtResult<ProductValue>>>; SqlStmtResult is in
 * crates/client-api-messages/src/http.rs. SATS ser/impls.rs serializes
 * ProductValue as a sequence and SumValue as [tag, payload]; Option metadata
 * uses named some/none variants. ser/serde.rs emits u64/u128/i64 as JSON
 * numbers and delegates u256 to ethnum's 0x-prefixed string serializer.
 * Identity is a one-field __identity__: U256 product (crates/lib/src/identity.rs).
 * Sources (all pinned):
 * https://github.com/clockworklabs/SpacetimeDB/blob/v2.16.3/crates/client-api-messages/src/http.rs
 * https://github.com/clockworklabs/SpacetimeDB/blob/v2.16.3/crates/sats/src/ser/impls.rs
 * https://github.com/clockworklabs/SpacetimeDB/blob/v2.16.3/crates/sats/src/ser/serde.rs
 * ethnum 1.5.3 src/serde.rs::Serialize for U256 emits the 0x prefix.
 * Exact serialized example and its Rust generator: __tests__/fixtures/publisher-sql-2.16.3/.
 * Integer precision requires JSON.parse reviver sources (Node 24).
 */
export function createPublisherSqlReader(args: {
	url: string;
	db: string;
	token: string;
	fetch?: typeof fetch;
}): (sql: string) => Promise<PublisherSqlRows> {
	if (!args.token) throw new Error("publisher SQL requires an authenticated token");
	const base = new URL(args.url.trim().replace(/^ws:/, "http:").replace(/^wss:/, "https:"));
	const endpoint = new URL(`v1/database/${encodeURIComponent(args.db)}/sql`, base);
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
		let body: string;
		try { body = await response.text(); }
		catch { throw new Error("publisher SQL body read failed"); }
		let statements: unknown;
		try {
			statements = JSON.parse(body, (_key, value, context?: { source: string }) => {
				if (typeof value !== "number" || Number.isSafeInteger(value)) return value;
				if (!context) throw new DecodeFailure("integer precision", "JSON");
				return /^-?\d+$/.test(context.source) ? BigInt(context.source) : value;
			});
		} catch (error) {
			// SyntaxError can echo response text. Only our own fixed diagnostics escape.
			if (error instanceof DecodeFailure) throw error;
			throw new Error("publisher SQL JSON parse failed");
		}
		if (!Array.isArray(statements) || statements.length !== 1)
			throw new DecodeFailure("statement array", "response");
		const statement = statements[0] as { schema?: { elements?: Element[] }; rows?: unknown[][] };
		if (!Array.isArray(statement?.schema?.elements) || !Array.isArray(statement.rows))
			throw new DecodeFailure("schema/rows", "statement[0]");
		try {
			const elements = statement.schema.elements;
			const rows = statement.rows.map((row, i) => product(elements, row, `row[${i}]`));
			const columns = elements.map((element, i) => nameOf(element, `schema.field[${i}]`));
			return Object.defineProperty(rows, "columns", { value: Object.freeze(columns), enumerable: false }) as PublisherSqlRows;
		} catch (error) {
			if (error instanceof DecodeFailure) throw error;
			throw new DecodeFailure("schema/type", "statement[0]");
		}
	};
}

function nameOf(element: Element, path: string): string {
	const name = element?.name?.some;
	if (typeof name !== "string") throw new DecodeFailure("field name", path);
	return name;
}

function product(elements: Element[], row: unknown, path: string): Record<string, unknown> {
	if (!Array.isArray(row) || row.length !== elements.length) throw new DecodeFailure("product", path);
	return Object.fromEntries(elements.map((element, index) => {
		const fieldPath = `${path}.field[${index}]`;
		return [nameOf(element, fieldPath), decode(element.algebraic_type, row[index], fieldPath)];
	}));
}

function decode(type: SqlType, value: unknown, path: string): unknown {
	if (!type || typeof type !== "object" || Array.isArray(type)) throw new DecodeFailure("type", path);
	if (type.Product) {
		const decoded = product(type.Product.elements, value, path);
		if ("__identity__" in decoded) {
			// SQL ProductValue uses ethnum's default 0x-prefixed U256 string.
			// Bare hex and numeric identities are not the verified 2.16.3 output format.
			const raw = decoded.__identity__;
			if (typeof raw !== "string" || !/^0x[0-9a-f]+$/i.test(raw))
				throw new DecodeFailure("identity", path);
			return new Identity(BigInt(raw)).toHexString();
		}
		return decoded;
	}
	if (type.Sum) {
		const variants = type.Sum.variants;
		if (!Array.isArray(value) || value.length !== 2 || !Number.isInteger(value[0]))
			throw new DecodeFailure("sum", path);
		const variant = variants[Number(value[0])];
		if (!variant) throw new DecodeFailure("sum tag", path);
		const name = nameOf(variant, `${path}.variant`);
		const decoded = decode(variant.algebraic_type, value[1], `${path}.payload`);
		if (name === "none") return undefined;
		if (name === "some") return decoded;
		return { tag: name, value: decoded };
	}
	if (type.Array) {
		// SATS byte arrays serialize as hex strings; other arrays as JSON arrays.
		if ("U8" in type.Array && typeof value === "string") return value;
		if (!Array.isArray(value)) throw new DecodeFailure("array", path);
		return value.map((entry, i) => decode(type.Array!, entry, `${path}[${i}]`));
	}
	if (["U64", "U128", "I64", "I128"].some((tag) => tag in type)) {
		if (typeof value !== "bigint" && !(typeof value === "number" && Number.isSafeInteger(value)))
			throw new DecodeFailure("integer", path);
	}
	// Ref schemas are not verified for publisher SQL; never interpret them as scalar rows.
	if ("Ref" in type) throw new DecodeFailure("unsupported Ref schema (not verified)", path);
	return value;
}
