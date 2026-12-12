import { expect, expectTypeOf, it, vi } from "vitest";
import { createRenderingFileOperations, type RenderingFileServices } from "../index.ts";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { runCli } from "../cli.ts";
import { createRecordIo } from "../output.ts";
import type { TerminalGraphPresentation } from "../spatial-graph-terminal.ts";
import { collect } from "./helpers.ts";

const read = { path: "map.toml", deps: ["dep.toml"], bundle: true };
const map = { ...read, graph: "hub", graphs: 1, places: 2, routes: 1, svg: "<svg>plain map</svg>", inventory: "Map inventory", availableGraphIds: ["hub"] };
const inspected = { ...read, bundleIds: ["demo"], rowKinds: { place_nodes: 2 }, includedFiles: [], missingIncludes: [] };
const written = { output: "out.toml", validationSkipped: false, valid: true, diagnostics: [] };
const mapWritten = { output: "map.svg", format: "svg", graph: "hub", places: 2, routes: 1, actors: 0, unreachable: [], inventory: "Map inventory" };
const context = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
function services(overrides: Partial<RenderingFileServices> = {}): RenderingFileServices {
	return { render: vi.fn(async () => ({ ok: true, result: written })), inspect: vi.fn(async () => inspected),
		mapInspect: vi.fn(async () => map), mapRender: vi.fn(async () => mapWritten), ...overrides };
}
function presentation(overrides: Partial<TerminalGraphPresentation> = {}): TerminalGraphPresentation {
	return { imageSequence: null, imageRows: 0, showedImage: false, inventory: "Map inventory", svg: map.svg,
		capabilities: { images: null, trueColor: false, hyperlinks: false }, skipReason: null, backend: "none", ...overrides };
}

it("returns lossless render rejection and schema-typed standalone map operations", async () => {
	const refused = { ...written, valid: false, diagnostics: [{ code: "fatal", severity: "fatal" as const, path: "input.json", message: "Refused" }] };
	const source = services({ render: async () => ({ ok: false, result: refused }) }), operations = createRenderingFileOperations(source);
	const outcome = await operations.render.run({ input: "input.json", output: "out.toml", noValidate: false }, context);
	expect(outcome).toMatchObject({ kind: "rejected", code: "validation_refused", result: refused });
	if (outcome.kind === "rejected") expectTypeOf(outcome.code).toEqualTypeOf<"validation_refused">();
	expect(await operations.mapInspect.run({ ...read, graphId: "hub" }, context)).toEqual({ kind: "ok", value: map });
	expect(source.mapInspect).toHaveBeenCalledExactlyOnceWith({ ...read, graphId: "hub" }, context.signal);
	if (false) {
		// @ts-expect-error map graph selector is a string
		operations.mapInspect.run({ ...read, graphId: 7 }, context);
		// @ts-expect-error file operations have no world grant
		operations.inspect.run(read, { ...context, world: {} });
	}
});

it.each(["human", "jsonl", "toon"] as const)("keeps records, SVG policy and next-step hints in %s", async format => {
	const source = services(), present = vi.fn(async () => presentation());
	const { svg: _svg, ...summary } = map;
	const refused = { ...written, valid: false, diagnostics: [{ code: "fatal", severity: "fatal" as const, path: "input.json", message: "Refused" }] };
	const cases = [
		{ argv: ["render", "--input", "input.json", "--output", "out.toml"], source: services({ render: async () => ({ ok: false, result: refused }) }), code: 2,
			record: { kind: "render_result", ...refused }, hint: 'Next:\n  sk docs --query "manifest validation" — understand why nothing was written\n  Fix the reported input fields, then run this render command again.' },
		{ argv: ["render", "--input", "input.json", "--output", "out.toml"], record: { kind: "render_result", ...written },
			hint: "Next:\n  sk validate out.toml — check the rendered manifest\n  sk inspect out.toml — review its populated row kinds" },
		{ argv: ["inspect", "map.toml", "--bundle", "--dep", "dep.toml"], record: { kind: "inspect_result", ...inspected },
			hint: "Next:\n  sk inspect --kind ROW_KIND — browse rows using an exact kind shown above\n  sk validate map.toml --bundle --dep dep.toml — check fatal manifest problems\n  sk lint map.toml --bundle --dep dep.toml — check non-fatal authoring problems" },
		{ argv: ["map-inspect", "map.toml", "--dep", "dep.toml", "--graph", "hub", "--images", "off"], record: { kind: "map_inspect_result", ...(format === "jsonl" ? map : summary) },
			hint: "Next:\n  sk map-render map.toml --bundle --dep dep.toml --graph hub --out map.svg — write the SVG file\n  sk inspect map.toml --bundle --dep dep.toml — review the rest of the bundle", terminal: true },
		{ argv: ["map-render", "map.toml", "--dep", "dep.toml", "--graph", "hub", "--images", "off"], record: Object.assign({ kind: "map_render_result", output: null, format: "terminal", graph: "hub" }, format === "jsonl" ? map : summary),
			hint: "Next: sk map-render map.toml --bundle --out map.svg — write the SVG file", terminal: true },
		{ argv: ["map-render", "map.toml", "--dep", "dep.toml", "--graph", "hub", "--out", "map.svg"], record: { kind: "map_render_result", ...mapWritten },
			hint: "Rendered map: map.svg\nNext: sk map-inspect map.toml --bundle --dep dep.toml — check reachability." },
	];
	for (const test of cases) {
		const actual = collect({ stdoutIsTTY: true }), expected = collect({ stdoutIsTTY: true }), sink = createRecordIo(expected.io, format);
		if (test.code === 2) sink.rejected?.("validation_refused", "Rendered manifest failed validation; nothing was written.");
		if (test.terminal && format === "human") sink.hint("Map inventory");
		sink.record(test.record); sink.hint(test.hint);
		expect(await runCli(["--format", format, ...test.argv], actual.io, undefined, undefined, { renderServices: test.source ?? source, filePresentation: present })).toBe(test.code ?? 0);
		expect(actual.out).toEqual(expected.out); expect(actual.err).toEqual(expected.err);
	}
	expect(present).toHaveBeenCalledTimes(format === "human" ? 2 : 0);
});

it.each(["map-inspect", "map-render"])("keeps %s terminal image bytes outside operation results", async command => {
	const source = services(), io = collect({ stdoutIsTTY: true }), bytes: Uint8Array[] = [];
	const present = vi.fn(async () => presentation({ showedImage: true, imageSequence: "\u001b[image-bytes", backend: "timg" }));
	expect(await runCli(["--format", "human", command, "map.toml", "--graph", "hub", "--images", "quarter"], {
		...io.io, writeBytes: data => { bytes.push(Uint8Array.from(data)); },
	}, undefined, undefined, { renderServices: source, filePresentation: present })).toBe(0);
	expect(Buffer.from(bytes[0]!).toString("binary")).toBe("\u001b[image-bytes");
	expect(io.out.join("\n")).toContain("2 places · 1 routes · graph hub");
	expect(io.out.join("\n")).not.toContain("plain map"); expect(io.out.join("\n")).not.toContain("image-bytes");
	expect(await createRenderingFileOperations(source).mapInspect.run(read, context)).toEqual({ kind: "ok", value: map });
});

it("keeps renderer failures at exit 1 without a preceding success or leaked listener", async () => {
	let started!: () => void, fail!: (reason: Error) => void;
	const starting = new Promise<void>(resolve => { started = resolve; });
	const presented = new Promise<TerminalGraphPresentation>((_resolve, reject) => { fail = reject; });
	const listeners = process.listenerCount("SIGINT"), io = collect({ stdoutIsTTY: true });
	const running = runCli(["--format", "human", "map-inspect", "map.toml"], io.io, undefined, undefined, {
		renderServices: services(), filePresentation: async () => { started(); return presented; },
	});
	await starting; expect(io.out).toEqual([]); expect(process.listenerCount("SIGINT")).toBe(listeners);
	fail(new Error("image backend failed")); expect(await running).toBe(1);
	expect(io.out.join("\n")).toContain("image backend failed"); expect(io.out.join("\n")).not.toContain("2 places");
	expect(process.listenerCount("SIGINT")).toBe(listeners);
});

it("rejects bad images and missing targets before file effects", async () => {
	for (const argv of [["map-inspect", "map.toml", "--images", "bad"], ["--no-target", "inspect"], ["render", "--input", "x"]]) {
		const source = services(), io = collect();
		expect(await runCli(["--format", "json", ...argv], io.io, undefined, undefined, { renderServices: source })).toBe(1);
		for (const effect of Object.values(source)) expect(effect).not.toHaveBeenCalled();
		expect(JSON.parse(io.out[0]!)).toMatchObject({ kind: "error", scope: "usage" });
	}
});

it.each(["map-inspect", "map-render"])("keeps %s text-only on a pipe even with images requested", async command => {
	for (const mode of ["auto", "kitty", "quarter"]) {
		const io = collect({ stdoutIsTTY: false }), present = vi.fn(), writeBytes = vi.fn();
		expect(await runCli([command, "map.toml", "--images", mode], { ...io.io, writeBytes }, undefined, undefined, { renderServices: services(), filePresentation: present })).toBe(0);
		expect(present).not.toHaveBeenCalled();
		expect(writeBytes).not.toHaveBeenCalled();
		expect(io.out.join("\n")).toContain("Map inventory");
		expect(io.out.join("\n")).not.toContain("\u001b");
	}
});
