import { describe, expect, it } from "vitest";
import { mapWorkerRuntimeOptions } from "../node/map-project";

const source = "file:///workspace/session/src/node/map-project.ts";
const packed = "file:///consumer/node_modules/@spellkave/session/dist/node/map-project.js";

describe("map worker runtime options", () => {
	it("adds the source loader without changing host flags or the input array", () => {
		const flags = ["--conditions=development", "--enable-source-maps"];
		expect(mapWorkerRuntimeOptions(source, flags)).toEqual({ execArgv: [...flags, "--import", "tsx"] });
		expect(flags).toEqual(["--conditions=development", "--enable-source-maps"]);
		expect(mapWorkerRuntimeOptions(source, [])).toEqual({ execArgv: ["--import", "tsx"] });
	});

	it.each([
		["--import", "tsx"],
		["--import=tsx"],
		["--import", "tsx/esm"],
		["--loader", "tsx"],
		["--experimental-loader=tsx"],
		["--require", "/repo/node_modules/tsx/dist/preflight.cjs", "--import",
			"file:///repo/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/loader.mjs"],
	])("inherits an existing tsx loader (%j)", (...loader) => {
		expect(mapWorkerRuntimeOptions(source, ["--enable-source-maps", ...loader])).toEqual({});
	});

	it("adds tsx alongside other loaders and ignores incidental tsx arguments", () => {
		const flags = ["--import=other-loader", "--conditions=tsx", "--require", "/repo/tsx/helper.cjs"];
		expect(mapWorkerRuntimeOptions(source, flags)).toEqual({ execArgv: [...flags, "--import", "tsx"] });
	});

	it("inherits host options unchanged for packed JavaScript", () => {
		expect(mapWorkerRuntimeOptions(packed, [])).toEqual({});
		expect(mapWorkerRuntimeOptions(packed, ["--conditions=development", "--import", "tsx"])).toEqual({});
	});
});
