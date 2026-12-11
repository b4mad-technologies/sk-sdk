import assert from "node:assert/strict";
import { test } from "node:test";
import { BINDINGS_DATA_READER, BINDINGS_DOCS_NAMER, BINDINGS_DOCS_READER, bindingsDataImportAllowed, bindingsPinProblems, namesBindings } from "../check-bindings-seam.ts";
import { checkSources, scanSources, coverageFailures, EXPECTED_CATALOG_CONSTANTS } from "../check-schema-contract.ts";
import { readBindingsSnapshot } from "../../packages/spellkave-world-client/scripts/generate-kernel-contract.ts";

const schema = readBindingsSnapshot();
function check(code: string, file = "packages/example/src/example.ts") {
	return checkSources(new Map([[file, code]]), schema);
}
function rejects(code: string, name: string, surface = "table") {
	const findings = check(code);
	assert.ok(findings.some(f => f.name === name && f.surface === surface), JSON.stringify(findings));
}

test("table and view catalog typos fail against the installed published schema", () => {
	assert.ok(schema.tables.action_definition);
	assert.ok(schema.views.entity_location);
	rejects('const CONNECTION_BASELINE = ["action_definition_typo"] as const;', "action_definition_typo");
	rejects('const REPLAY_PANEL_TABLES = ["entity_location_typo"] as const;', "entity_location_typo");
	for (const name of ["READER_SCOPED_TABLES", "OPTIONAL_SATELLITE_TABLES", "SNAPSHOT_TABLE_NAMES"])
		rejects(`const ${name} = ["retired_view"];`, "retired_view");
});

test("reader declarations and referenced/spread lists are checked", () => {
	rejects('const names = ["missing_view"]; const requiredTables = [...names];', "missing_view");
	rejects('const tagTables: RequiredTables<["missing_view"]> = ["missing_view"];', "missing_view");
	rejects('registerReaderManifest({ requiredTables: ["missing_view"] });', "missing_view");
	assert.equal(check('const requiredTables = ["action_definition", "entity_location"];').length, 0);
});

test("relative imported catalogs retain their source location", () => {
	const findings = checkSources(new Map([
		["packages/example/src/names.ts", 'export const names = ["missing_view"];'],
		["packages/example/src/example.ts", 'import { names as tables } from "./names"; const requiredTables = [...tables];'],
	]), schema);
	assert.deepEqual(findings.map(f => [f.file, f.line, f.name]), [["packages/example/src/names.ts", 1, "missing_view"]]);
});

test("raw and otherwise private subscriptions fail, including referenced queries and joins", () => {
	rejects('conn.subscriptionBuilder().subscribe("SELECT * FROM raw_entity_tag");', "raw_entity_tag");
	rejects(
		'const queries = ["SELECT * FROM private_missing"]; subscribeLiveQueries(conn, queries, callbacks);',
		"private_missing",
	);
	rejects(
		'conn.subscribe(`SELECT * FROM entity JOIN raw_entity_tag ON entity.entity_id = raw_entity_tag.entity_id`);',
		"raw_entity_tag",
	);
	rejects('const tables = ["raw_entity_tag"]; conn.subscribe(tables.map(t => `SELECT * FROM ${t}`));', "raw_entity_tag");
	rejects('conn.subscribe(tables => tables.retiredView.build());', "retiredView");
	assert.equal(check('conn.subscribe(tables => tables.entityLocation.build());').length, 0);
	assert.equal(check('publisherSql("SELECT * FROM raw_entity_tag");').length, 0);
});

test("private tables are rejected even when present in a schema", () => {
	const definition = schema.tables.action_definition;
	if (!definition) throw new Error("missing action_definition schema fixture");
	const altered = {
		...schema,
		tables: { ...schema.tables, private_table: { ...definition, access: "private" } },
	};
	assert.equal(
		checkSources(new Map([["example.ts", 'conn.subscribe("SELECT * FROM private_table");']]), altered)[0]?.name,
		"private_table",
	);
});

test("reducer and procedure typos fail through snake/camel and cast/alias accessors", () => {
	rejects('invokeLiveReducer(conn, "rRetiredReducer", {});', "rRetiredReducer", "reducer");
	rejects('conn.reducers.rRetiredReducer({});', "rRetiredReducer", "reducer");
	rejects('const ports = conn.reducers; (ports as any)["r_retired_reducer"]({});', "r_retired_reducer", "reducer");
	rejects('(session.conn.reducers as unknown as Ports).rRetiredReducer({});', "rRetiredReducer", "reducer");
	rejects('const ports = liveReducerPorts(conn); ports.rRetiredReducer({});', "rRetiredReducer", "reducer");
	rejects('session.conn.procedures.retiredProbe({});', "retiredProbe", "procedure");
	rejects('context.controlReducers.rRetiredReducer({});', "rRetiredReducer", "reducer");
	rejects('const { rRetiredReducer: call } = conn.reducers; call({});', "rRetiredReducer", "reducer");
	assert.equal(check(`
		invokeLiveReducer(conn, "rMove", {});
		conn.reducers.r_move({});
		conn.procedures.probeManipulate({});
	`).length, 0);
});

test("string snapshot lookups accept snake and camel names and reject typos", () => {
	for (const fn of [
		"firstPopulatedHandle", "liveTableRows", "liveTableRowsOptional", "rows",
		"tableRows", "readLiveRows", "readScopedTableRows",
	]) {
		rejects(`${fn}(db, "retiredView");`, "retiredView");
		assert.equal(check(`${fn}(db, "entity_location", "entityLocation");`).length, 0);
	}
});

test("fixture constructor table keys fail, including the nonexistent visible_affordance", () => {
	rejects('snapshotDbFromFixture({ visible_affordance: [] });', "visible_affordance");
	rejects('const tables = { visible_affordance: [] }; makeDb(tables);', "visible_affordance");
	assert.equal(check('makeDb({entity_location: []});', "packages/example/src/__tests__/example.test.ts").length, 0);
	assert.equal(check('makeDb({visible_affordance: []});', "packages/example/src/__tests__/example.test.ts").length, 1);
});

test("typed row fixture constructors count and check public table keys", () => {
	rejects('snapshotDbFromRows({ retired_view: [] });', "retired_view");
	rejects('snapshotDbFromRows({ raw_entity_tag: [] });', "raw_entity_tag");
	const scan = scanSources(new Map([["packages/example/src/__tests__/fixture.test.ts",
		'const rows = { entity_location: [] }; snapshotDbFromRows(rows);',
	]]), schema);
	assert.equal(scan.findings.length, 0);
	assert.equal(scan.counts.fixtureConstructors, 1);
});

test("optional exceptions cannot exempt a subscription or a catalog", () => {
	const file = "packages/spellkave-host/src/authoring/live-author-target.ts";
	assert.equal(check('liveTableRowsOptional(db, "containment_policy_definition");', file).length, 0);
	assert.equal(check('const requiredTables = ["containment_policy_definition"];', file).length, 1);
	assert.equal(check('conn.subscribe("SELECT * FROM containment_policy_definition");', file).length, 1);
});

test("the bindings seam recognizes filesystem imports and excludes lookalike packages", () => {
	assert.equal(namesBindings("../../spellkave-world-client/node_modules/@spellkave/bindings/dist/world/index.js"), true);
	assert.equal(namesBindings("@spellkave/bindings-fixture"), false);
});

test("author-tools reads only bindings data files, and only from its two readers", () => {
	const allowed = (file: string, specifier: string) => bindingsDataImportAllowed(file, specifier);
	for (const json of ["@spellkave/bindings/world.docs.json", "@spellkave/bindings/world.schema.json"])
		assert.equal(allowed(BINDINGS_DATA_READER, json), true, json);
	assert.equal(allowed(BINDINGS_DATA_READER, "@spellkave/bindings/docs/client/README.md"), false);
	assert.equal(allowed(BINDINGS_DOCS_READER, "@spellkave/bindings/docs/client/topics/first-place.md"), true);
	assert.equal(allowed(BINDINGS_DOCS_READER, "@spellkave/bindings/world.docs.json"), true);
	for (const reader of [BINDINGS_DATA_READER, BINDINGS_DOCS_READER])
		for (const code of [
			"@spellkave/bindings",
			"@spellkave/bindings/world",
			"@spellkave/bindings/epoch.json",
			"@spellkave/bindings/docs/../dist/world/index.js",
			"@spellkave/bindings/docs/client/./../../world",
		])
			assert.equal(allowed(reader, code), false, `${reader} ${code}`);
	// The docs corpus may name a docs file as data, nothing else.
	assert.equal(allowed(BINDINGS_DOCS_NAMER, "@spellkave/bindings/docs/client/topics/first-place.md"), true);
	for (const refused of [
		"@spellkave/bindings/world.docs.json",
		"@spellkave/bindings/world.schema.json",
		"@spellkave/bindings",
		"@spellkave/bindings/world",
		"@spellkave/bindings/docs/../dist/world/index.js",
	])
		assert.equal(allowed(BINDINGS_DOCS_NAMER, refused), false, refused);
	const other = BINDINGS_DATA_READER.replace("bindings-data.ts", "explain-tools.ts");
	assert.equal(allowed(other, "@spellkave/bindings/world.docs.json"), false);
	assert.equal(allowed(other, "@spellkave/bindings/docs/client/README.md"), false);
});

test("world-client and author-tools pin the same exact bindings version", () => {
	const client = "@spellkave/world-client", tools = "@spellkave/author-tools";
	assert.deepEqual(bindingsPinProblems({ [client]: "3.0.1", [tools]: "3.0.1" }), []);
	assert.equal(bindingsPinProblems({ [client]: "3.0.1", [tools]: "3.0.0" }).length, 1);
	assert.match(bindingsPinProblems({ [client]: "3.0.1", [tools]: "^3.0.1" })[0]!, /not an exact version/);
	assert.match(bindingsPinProblems({ [client]: "3.0.1", [tools]: undefined })[0]!, /does not declare/);
});

test("local catalogs respect lexical scopes", () => {
	const findings = check(`
		const names = ["missing_outer"];
		function other() { const names = ["entity"]; return names; }
		const requiredTables = names;
	`);
	assert.deepEqual(findings.map(f => f.name), ["missing_outer"]);
});

test("toy fixture exceptions are limited to the two documented handles", () => {
	const file = "packages/spellkave-world-client/src/__tests__/snapshot-rows.test.ts";
	assert.equal(check('snapshotDbFromFixture({ first: [], second: [] });', file).length, 0);
	assert.equal(check('snapshotDbFromFixture({ missing_table: [] });', file).length, 1);
});

test("workspace package imports and renamed re-exports resolve to their defining catalog", () => {
	const findings = checkSources(new Map([
		["packages/spellkave-cli/src/cli.ts", `
			import { EXPLAIN_VOCABULARY_TABLES as names } from "@spellkave/author-tools";
			registerReaderManifest({ requiredTables: [...names] });
		`],
		["packages/spellkave-author-tools/src/index.ts",
			'export { tables as EXPLAIN_VOCABULARY_TABLES } from "./explain-tools";'],
		["packages/spellkave-author-tools/src/explain-tools.ts", 'export const tables = ["missing_cross_package_view"];'],
	]), schema);
	assert.deepEqual(findings.map(f => [f.file, f.name]), [
		["packages/spellkave-author-tools/src/explain-tools.ts", "missing_cross_package_view"],
	]);
});

function coveredTree() {
	return scanSources(new Map([["packages/example/src/example.ts", `
		${EXPECTED_CATALOG_CONSTANTS.map(name =>
		`const ${name} = ["${name === "STRICT_REDUCERS" ? "r_move" : "entity"}"];`
	).join("\n")}
		invokeLiveReducer(conn, "rMove", {});
		conn.procedures.probeManipulate({});
		conn.subscribe("SELECT * FROM entity");
		snapshotDbFromFixture({ entity: [] });
	`]]), schema);
}

test("coverage records every group and requires every expected catalog", () => {
	const result = coveredTree();
	assert.deepEqual(coverageFailures(result), []);
	assert.equal(result.counts.catalogConstants, EXPECTED_CATALOG_CONSTANTS.length);
	assert.ok(Object.values(result.counts).every(count => count > 0));
	const renamed = { ...result, catalogsFound: result.catalogsFound.filter(name => name !== "CONNECTION_BASELINE") };
	assert.deepEqual(coverageFailures(renamed), ["expected catalog constant not found: CONNECTION_BASELINE"]);
});

test("a renamed or missing catalog in the source tree fails coverage", () => {
	const result = scanSources(new Map([["example.ts", 'const RENAMED_BASELINE = ["entity"];']]), schema);
	assert.ok(coverageFailures(result).includes("expected catalog constant not found: CONNECTION_BASELINE"));
	assert.equal(result.counts.catalogConstants, 0);
});

test("each empty coverage group fails closed", () => {
	const result = coveredTree();
	for (const group of Object.keys(result.counts)) {
		const empty = { ...result, counts: { ...result.counts, [group]: 0 } };
		assert.deepEqual(coverageFailures(empty), [`no checks recorded for group: ${group}`]);
	}
});
