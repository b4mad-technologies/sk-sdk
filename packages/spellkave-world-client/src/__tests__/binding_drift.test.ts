// Unit tests for runtime schema surface fetch.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	BindingDriftError,
	fetchServerSurface,
	fetchModuleVersion,
	parseServerSurface,
	SchemaInventoryError,
} from "../core/binding_drift";

const STUB_SCHEMA = {
	sections: [
		{ CaseConversionPolicy: { None: [] } },
		{ Typespace: { types: [] } },
		{
			Tables: [
				{ source_name: "world_time" },
				{ source_name: "config" },
				{ source_name: "unrelated_table" },
			],
		},
		{
			Views: [
				{ source_name: "evaluation_provenance", is_public: true },
				{ source_name: "private_debug_view", is_public: false },
			],
		},
		{
			Reducers: [
				{ source_name: "r_move" },
				{ source_name: "r_sense" },
				{ source_name: "other_reducer" },
			],
		},
	],
};

function stubFetch(schema: unknown, status = 200) {
	return vi.fn().mockResolvedValue({
		ok: status >= 200 && status < 300,
		status,
		statusText: status === 200 ? "OK" : "Error",
		json: () => Promise.resolve(schema),
	});
}

describe("fetchServerSurface", () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		globalThis.fetch = stubFetch(STUB_SCHEMA) as unknown as typeof fetch;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.restoreAllMocks();
	});

	it("returns sorted table and reducer names", async () => {
		await expect(fetchServerSurface("http://localhost:3000", "spellkave-dev")).resolves.toEqual({
			tables: ["config", "evaluation_provenance", "unrelated_table", "world_time"],
			reducers: ["other_reducer", "r_move", "r_sense"],
		});
	});

	it("rejects duplicate table names", async () => {
		globalThis.fetch = stubFetch({
			sections: [
				{ CaseConversionPolicy: { None: [] } },
				{ Typespace: {} },
				{ Tables: [{ source_name: "config" }, { source_name: "config" }] },
				{ Views: [] },
				{ Reducers: [{ source_name: "r_move" }] },
			],
		}) as unknown as typeof fetch;
		await expect(
			fetchServerSurface("http://localhost:3000", "spellkave-dev"),
		).rejects.toBeInstanceOf(SchemaInventoryError);
	});

	it("rejects a view missing is_public", async () => {
		globalThis.fetch = stubFetch({
			sections: [
				{ CaseConversionPolicy: { None: [] } },
				{ Typespace: {} },
				{ Tables: [{ source_name: "config" }] },
				{ Views: [{ source_name: "notable_events" }] },
				{ Reducers: [{ source_name: "r_move" }] },
			],
		}) as unknown as typeof fetch;
		await expect(
			fetchServerSurface("http://localhost:3000", "spellkave-dev"),
		).rejects.toBeInstanceOf(SchemaInventoryError);
	});

	it("rejects a duplicate Tables section", async () => {
		globalThis.fetch = stubFetch({
			sections: [
				{ CaseConversionPolicy: { None: [] } },
				{ Typespace: {} },
				{ Tables: [{ source_name: "config" }] },
				{ Tables: [{ source_name: "world_time" }] },
				{ Views: [] },
				{ Reducers: [{ source_name: "r_move" }] },
			],
		}) as unknown as typeof fetch;
		await expect(
			fetchServerSurface("http://localhost:3000", "spellkave-dev"),
		).rejects.toBeInstanceOf(SchemaInventoryError);
	});

	it("rejects a malformed optional table entry among valid names", async () => {
		globalThis.fetch = stubFetch({
			sections: [
				{ CaseConversionPolicy: { None: [] } },
				{ Typespace: {} },
				{
					Tables: [{ source_name: "config" }, { source_name: "world_time" }, {}],
				},
				{ Views: [] },
				{ Reducers: [{ source_name: "r_move" }] },
			],
		}) as unknown as typeof fetch;
		await expect(
			fetchServerSurface("http://localhost:3000", "spellkave-dev"),
		).rejects.toBeInstanceOf(SchemaInventoryError);
	});

	it("throws on non-2xx HTTP response", async () => {
		globalThis.fetch = stubFetch({}, 503) as unknown as typeof fetch;
		await expect(fetchServerSurface("http://localhost:3000", "spellkave-dev")).rejects.toThrow(
			/Schema fetch failed: 503/,
		);
	});

	it("throws on network error", async () => {
		globalThis.fetch = vi
			.fn()
			.mockRejectedValue(new Error("fetch failed")) as unknown as typeof fetch;
		await expect(fetchServerSurface("http://localhost:3000", "spellkave-dev")).rejects.toThrow(
			"fetch failed",
		);
	});

	it("rejects a schema body missing sections", async () => {
		globalThis.fetch = stubFetch({}) as unknown as typeof fetch;
		await expect(
			fetchServerSurface("http://localhost:3000", "spellkave-dev"),
		).rejects.toBeInstanceOf(SchemaInventoryError);
	});

	it("rejects a schema body missing Tables", async () => {
		globalThis.fetch = stubFetch({
			sections: [{ Views: [] }, { Reducers: [] }],
		}) as unknown as typeof fetch;
		await expect(
			fetchServerSurface("http://localhost:3000", "spellkave-dev"),
		).rejects.toBeInstanceOf(SchemaInventoryError);
	});

	it("fetches from the correct URL", async () => {
		const mockFetch = stubFetch(STUB_SCHEMA);
		globalThis.fetch = mockFetch as unknown as typeof fetch;
		await fetchServerSurface("http://mynode:4000", "mydb");
		expect(mockFetch).toHaveBeenCalledWith("http://mynode:4000/v1/database/mydb/schema?version=10");
	});
});

describe("Procedures section", () => {
	const url = "http://example/schema";
	const required = [
		{ CaseConversionPolicy: { None: [] } },
		{ Typespace: {} },
		{ Tables: [{ source_name: "config" }] },
		{ Views: [] },
		{ Reducers: [{ source_name: "r_move" }] },
	];

	it("accepts a schema with a Procedures array", () => {
		expect(
			parseServerSurface(
				{
					sections: [...required, { Procedures: [{ source_name: "probe_manipulate" }] }],
				},
				url,
			),
		).toEqual({ tables: ["config"], reducers: ["r_move"] });
	});

	it("accepts a schema without a Procedures section", () => {
		expect(parseServerSurface({ sections: required }, url)).toEqual({
			tables: ["config"],
			reducers: ["r_move"],
		});
	});

	it("accepts the probe-by-rollback module schema", () => {
		const schemaPath = resolve(
			dirname(fileURLToPath(import.meta.url)),
			"./fixtures/probe-by-rollback-schema.json",
		);
		expect(parseServerSurface(JSON.parse(readFileSync(schemaPath, "utf8")), schemaPath)).toEqual({
			tables: ["thing"],
			reducers: ["ok_reducer", "probe_reducer"],
		});
	});
});

describe("forward-compatible inventory sections", () => {
	const url = "http://example/schema";
	const fixture = JSON.parse(readFileSync(
		new URL("./fixtures/environment-schema-3.3.0.json", import.meta.url), "utf8",
	));

	it("reads Environment declarations without adding them to the drift surface", () => {
		const skipped = vi.fn();
		expect(parseServerSurface(fixture, url, skipped)).toEqual({ tables: ["config"], reducers: ["r_move"] });
		expect(skipped).not.toHaveBeenCalled();
	});

	it("does not inspect Environment declaration details used by newer servers", () => {
		expect(parseServerSurface({
			sections: [...STUB_SCHEMA.sections, { Environment: [{ future_type: true }] }],
		}, url)).toEqual(parseServerSurface(STUB_SCHEMA, url));
	});

	it.each([null, {}, "future", [], [{ nested: true }]])("skips unknown payloads: %j", (payload) => {
		const skipped = vi.fn();
		expect(parseServerSurface({ sections: [...fixture.sections, { FutureSection: payload }] }, url, skipped))
			.toEqual(parseServerSurface(fixture, url));
		expect(skipped).toHaveBeenCalledExactlyOnceWith("FutureSection");
	});

	it.each([null, [], "FutureSection", {}, { FutureSection: [], AnotherSection: [] }])(
		"refuses malformed section wrappers: %j", (section) => {
			expect(() => parseServerSurface({ sections: [...fixture.sections, section] }, url))
				.toThrow("malformed section");
		},
	);

	it.each(["Environment", "FutureSection"])("refuses duplicate %s sections", (kind) => {
		expect(() => parseServerSurface({
			sections: [...STUB_SCHEMA.sections, { [kind]: [] }, { [kind]: [] }],
		}, url)).toThrow(`duplicate ${kind} section`);
	});

	it.each(["Environment", "Tables", "Reducers", "Views", "Procedures"])("still requires %s arrays", (kind) => {
		expect(() => parseServerSurface({
			sections: [...STUB_SCHEMA.sections.filter((s) => !(kind in s)), { [kind]: {} }],
		}, url)).toThrow(`${kind} is not an array`);
	});

	it("reports skipped sections through the fetch helper without changing its surface", async () => {
		const skipped = vi.fn();
		vi.stubGlobal("fetch", stubFetch({ sections: [...fixture.sections, { FutureSection: null }] }));
		try {
			await expect(fetchServerSurface("http://example", "world", skipped))
				.resolves.toEqual(parseServerSurface(fixture, url));
			expect(skipped).toHaveBeenCalledExactlyOnceWith("FutureSection");
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

describe("SpacetimeDB 2.16.3 served inventories", () => {
	it.each([
		["world", 315, 115],
		["control", 24, 27],
	] as const)("parses every section of the captured %s schema", (module, tables, reducers) => {
		const path = new URL(`./fixtures/served-${module}-schema-2.16.3.json.gz`, import.meta.url);
		const schema = JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
		const surface = parseServerSurface(schema, path.href);
		expect(surface.tables).toHaveLength(tables);
		expect(surface.reducers).toHaveLength(reducers);
		if (module === "world") {
			expect(surface.tables).toContain("event_autonomy_job");
			expect(schema.sections.find((s: Record<string, unknown>) => "Procedures" in s).Procedures).toHaveLength(1);
			expect(schema.sections.find((s: Record<string, unknown>) => "ViewPrimaryKeys" in s).ViewPrimaryKeys).toHaveLength(2);
		}
	});
});

describe("ViewPrimaryKeys section", () => {
	const url = "http://example/schema";
	const key = { view_source_name: "evaluation_provenance", columns: ["id"] };
	const parse = (value: unknown) => parseServerSurface({
		sections: [{ ViewPrimaryKeys: value }, ...STUB_SCHEMA.sections],
	}, url);

	it("accepts keys before Views, composite keys, and private views without changing the surface", () => {
		expect(parse([
			{ ...key, columns: ["id", "revision"] },
			{ view_source_name: "private_debug_view", columns: ["id"] },
		])).toEqual(parseServerSurface(STUB_SCHEMA, url));
		expect(parse([])).toEqual(parseServerSurface(STUB_SCHEMA, url));
	});

	it.each([
		null, {}, "keys", [null], [[]], ["key"], [{}],
		[{ columns: ["id"] }],
		[{ ...key, view_source_name: "" }],
		[{ ...key, view_source_name: " " }],
		[{ ...key, view_source_name: 1 }],
		[{ ...key, view_source_name: "missing_view" }],
		[{ ...key, view_source_name: "config" }],
		[{ view_source_name: key.view_source_name }],
		[{ ...key, columns: null }],
		[{ ...key, columns: "id" }],
		[{ ...key, columns: [] }],
		[{ ...key, columns: [0] }],
		[{ ...key, columns: [null] }],
		[{ ...key, columns: [""] }],
		[{ ...key, columns: [" "] }],
		[{ ...key, columns: ["id", "id"] }],
		[{ ...key, extra: true }],
		[key, key],
		[key, { ...key, view_source_name: "missing_view" }],
	].map((value) => [value]))("rejects malformed primary keys: %j", (value) => {
		expect(() => parse(value)).toThrow(SchemaInventoryError);
	});

	it("rejects duplicate sections", () => {
		expect(() => parseServerSurface({
			sections: [...STUB_SCHEMA.sections, { ViewPrimaryKeys: [] }, { ViewPrimaryKeys: [] }],
		}, url)).toThrow("duplicate ViewPrimaryKeys section");
	});

	it("rejects keys when Views is absent", () => {
		expect(() => parseServerSurface({
			sections: [...STUB_SCHEMA.sections.filter((s) => !("Views" in s)), { ViewPrimaryKeys: [key] }],
		}, url)).toThrow("unknown view");
	});
});

describe("BindingDriftError", () => {
	it("carries name-set surfaces and mismatch kind", () => {
		const err = new BindingDriftError(
			{ tables: ["config"], reducers: ["r_move"] },
			{ tables: [], reducers: ["r_move"] },
			"table",
		);

		expect(err).toMatchObject({
			name: "BindingDriftError",
			expected: { tables: ["config"], reducers: ["r_move"] },
			actual: { tables: [], reducers: ["r_move"] },
			mismatchKind: "table",
			scope: "consumed",
		});
	});
});


describe("fetchModuleVersion", () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each([undefined, "test-token"])("reads the public version view with optional authentication", async (token) => {
		const request = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ rows: [["4.3.0"]] }] });
		vi.stubGlobal("fetch", request);
		await expect(fetchModuleVersion("https://node.test", "world", token)).resolves.toBe("4.3.0");
		expect(request).toHaveBeenCalledWith("https://node.test/v1/database/world/sql", expect.objectContaining({
			method: "POST",
			body: "SELECT version FROM schema_version",
			headers: { "Content-Type": "text/plain", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
			signal: expect.any(AbortSignal),
		}));
	});

	it.each([
		[], [{ rows: [] }], [{ rows: [[42]] }], [{ rows: [["unexpected response\ncontent"]] }],
		[{ rows: [["4.3.0"], ["4.4.0"]] }], { error: "not a SQL result" },
	].map((body) => ({ body })))("ignores unavailable or malformed version metadata: %j", async ({ body }) => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => body }));
		await expect(fetchModuleVersion("https://node.test", "world")).resolves.toBeUndefined();
	});

	it.each(["http", "transport", "json", "timeout"])("preserves the shape refusal on %s failure", async (failure) => {
		vi.stubGlobal("fetch", vi.fn().mockImplementation(async (_url, init) => {
			if (failure === "timeout") {
				return new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
			}
			if (failure === "transport") throw new Error("offline");
			return { ok: failure !== "http", json: async () => { throw new SyntaxError("invalid JSON"); } };
		}));
		await expect(fetchModuleVersion("https://node.test", "world")).resolves.toBeUndefined();
	});
});
