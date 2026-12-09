import { describe, expect, it, vi } from "vitest";
import { emitShapeMismatches, shapeMismatchFields } from "../core/shape_telemetry";

const fields = shapeMismatchFields([
	{ verdict: "breaking", item: "table actor", detail: "column changed" },
	{ verdict: "breaking", item: "table actor", detail: "second change" },
], "world", 1);

describe("host-neutral shape telemetry", () => {
	it("groups one item and bounds the detail", () => {
		expect(fields).toEqual([{
			shape_mode: "warn",
			shape_database: "world",
			shape_item: "table actor",
			shape_detail: "column changed; second change",
			client_epoch: 1,
		}]);
		const long = shapeMismatchFields([
			{ verdict: "breaking", item: "table actor", detail: "x".repeat(2000) },
		], "world", 1);
		expect(long[0]?.shape_detail).toHaveLength(1000);
	});

	it("does nothing without a host emitter or fresh mismatches", async () => {
		await expect(emitShapeMismatches(fields, "42")).resolves.toBeUndefined();
		const emit = vi.fn();
		await emitShapeMismatches([], "42", emit);
		expect(emit).not.toHaveBeenCalled();
	});

	it.each([
		() => { throw new Error("sync delivery failed"); },
		async () => { throw new Error("async delivery failed"); },
	])("isolates host delivery failures", async (emit) => {
		await expect(emitShapeMismatches(fields, "42", emit)).resolves.toBeUndefined();
	});
});
