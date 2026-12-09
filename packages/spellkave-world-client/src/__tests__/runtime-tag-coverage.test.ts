import { snapshotDbFromRows } from "../testing";
import { describe, expect, it } from "vitest";
import { rows } from "../core/readers/_helpers";
import type { SnapshotDb } from "../reader-manifest";

function snapshot(status?: string, version = 1, includeView = true): SnapshotDb {
	const tables = snapshotDbFromRows({
		...(includeView
			? { entity_tag: [{ entityId: 7n, tag: "admitted" }] }
			: {}),
		...(status
			? { entity_tag_coverage: [{ status, projectionVersion: version }] }
			: {}),
	});
	return new Proxy(tables, {
		get(target, key) {
			if (key === "raw_entity_tag") throw new Error("private base read attempted");
			return Reflect.get(target, key);
		},
	});
}
describe("runtime tag coverage", () => {
	it("delivers admitted tags only with the paired complete current projection", () => {
		expect(rows(snapshot("complete"), "entity_tag")).toEqual([
			{ entityId: 7n, tag: "admitted" },
		]);
	});
	it.each([
		undefined,
		"incomplete",
		"outside_read_scope",
		"reader_unavailable",
	])("refuses %s coverage without touching the raw base", (status) => {
		expect(() => rows(snapshot(status), "entity_tag")).toThrow("reader_unavailable");
	});
	it("refuses a future protocol or a missing admitted view despite complete metadata", () => {
		expect(() => rows(snapshot("complete", 2), "entity_tag")).toThrow("reader_unavailable");
		expect(() => rows(snapshot("complete", 1, false), "entity_tag")).toThrow(
			"reader_unavailable",
		);
	});
});
