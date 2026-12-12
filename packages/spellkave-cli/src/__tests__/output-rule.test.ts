import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "@toon-format/toon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authorFacingToolDefinitions } from "@spellkave/author-tools";
import { playerFacingToolDefinitions } from "@spellkave/host/player-tools";
import { extractOutputFormat, runCli } from "../cli.ts";
import { collect } from "./helpers.ts";
import { createRecordIo } from "../output.ts";
import { renderAuthorResult } from "../author-operation-render.ts";

let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "sk-output-rule-"));
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "");
	vi.stubEnv("SPACETIME_CONFIG_PATH", join(home, "absent.toml"));
	vi.stubEnv("SPELLKAVE_URL", "http://offline.invalid");
	vi.stubEnv("SPELLKAVE_DB", "fixture");
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", `e30.${Buffer.from('{"exp":4102444800}').toString("base64url")}.synthetic`);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

const bundle = fileURLToPath(new URL("./fixtures/catalog/manifest.toml", import.meta.url));
const commands = [
	["eval", "1 + 1", "--kind", "int"],
	["--actor", "hero-1", "scene"],
	["docs", "onramp"],
	["explain", "table", "entity"],
	["--target", bundle, "explore", "search", "torch", "--collection", "definitions"],
	["version"], ["list"], ["config", "current-context"], ["validate", bundle],
];
async function invoke(argv: string[], playerContent = "Shared player text") {
	const capture = collect({ stdoutIsTTY: false });
	const connect = vi.fn(async () => { throw new Error("must not connect"); });
	const code = await runCli(argv, capture.io, connect, connect, {
		plugins: { entries: [], load: vi.fn() },
		openPlayerSession: async () => ({
			invoke: async () => ({ id: 1, ok: true, result: { content: [{ type: "text", text: playerContent }], details: { scene: "fixture" } } }),
			close() {},
		}),
	});
	expect(connect).not.toHaveBeenCalled();
	return { code, text: capture.out.join("\n"), content: capture.out[0] };
}

function withoutFormatFlag(value: Awaited<ReturnType<typeof invoke>>) {
	return { ...value,
		text: value.text.replace(/--format (?:text|human|auto|json|jsonl|toon) /g, ""),
		content: value.content?.replace(/--format (?:text|human|auto|json|jsonl|toon) /g, ""),
	};
}

describe.each(commands.map(command => ({ command, name: command.join(" ") })))("output rule: $name", ({ command }) => {
	it("defaults to text without a TTY", async () => {
		const plain = await invoke(command);
		expect(withoutFormatFlag(plain)).toEqual(withoutFormatFlag(await invoke(["--format", "text", ...command])));
		expect(plain.text.trimStart()).not.toMatch(/^(?:\{|\[)/);
	});
	it.each(["text", "json", "jsonl", "toon"])("accepts %s before and after the verb, and via config", async format => {
		const before = await invoke(["--format", format, ...command]);
		expect(before.code).toBe(0);
		expect(await invoke([...command, "--format", format])).toEqual(before);
		expect(await invoke([...command, `--format=${format}`])).toEqual(before);
		if (format === "json" || format === "jsonl") {
			expect(JSON.parse(before.text)).toBeTypeOf("object");
			expect(await invoke([...command, "--format", "json"])).toEqual(before);
		} else if (format === "toon") expect(decode(before.text)).toBeTypeOf("object");
		// Use the CLI's actual config path so this exercises persistent defaults too.
		const pathResult = await invoke(["--format", "json", "config", "path"]);
		const paths = JSON.parse(pathResult.text);
		const globalPath = paths.paths.find((entry: { scope: string }) => entry.scope === "global").path;
		expect(globalPath).toBeTypeOf("string");
		mkdirSync(dirname(globalPath), { recursive: true });
		writeFileSync(globalPath, `[output]\nformat = "${format}"\n`);
		const configured = await invoke(command);
		// Explore follow-up commands echo explicit flags; a configured default needs no flag.
		expect(withoutFormatFlag(configured)).toEqual(withoutFormatFlag(before));
	});
});

it("reserves output format across both tool registries", () => {
	for (const def of [...authorFacingToolDefinitions, ...playerFacingToolDefinitions]) {
		expect((def.parameters as { properties?: object }).properties, def.name).not.toHaveProperty("format");
	}
});
it("prints player content verbatim", async () => {
	expect((await invoke(["--actor", "hero-1", "scene"])).text.split("\n")[0]).toBe("Shared player text");
});
it("keeps help text-only with every format and removes explain --human", async () => {
	const text = await invoke(["help"]);
	for (const format of ["text", "json", "jsonl", "toon"]) expect(await invoke(["help", "--format", format])).toEqual(text);
	expect((await invoke(["explain", "table", "entity", "--human"])).code).toBe(1);
});

it.each([
	["eval", "1 + 1", "--kind", "int"],
	["--target", bundle, "query", "--kind", "entity_definitions"],
])("projects JSON-dump content as readable text: %j", async (...args) => {
	const text = await invoke(args);
	expect(text.code).toBe(0);
	expect(text.text.trimStart()).not.toMatch(/^(?:\{|\[)/);
	expect(() => JSON.parse(text.text)).toThrow();
});

it("retains copyable explore commands and global flags in text mode", async () => {
	const result = await invoke(["--target", bundle, "explore", "search", "torch", "--collection", "definitions"]);
	expect(result.code).toBe(0);
	expect(result.text).toContain(`sk --target ${bundle} explore detail entity_definitions demo/torch`);
});

it("keeps a schema-owned format flag with the tool", () => {
	const definition = authorFacingToolDefinitions.find(def => def.name === "spellkave_eval")!;
	const properties = (definition.parameters as { properties: Record<string, unknown> }).properties;
	try {
		properties.format = { type: "string" };
		expect(extractOutputFormat(["--format", "json", "eval", "1 + 1", "--format", "custom"])).toEqual({ format: "json", argv: ["eval", "1 + 1", "--format", "custom"] });
		expect(extractOutputFormat(["tool", "spellkave_eval", "--format=custom"])).toEqual({ format: undefined, argv: ["tool", "spellkave_eval", "--format=custom"] });
	} finally { delete properties.format; }
});
it("rewrites the map file alias only for the actual map-render verb", () => {
	expect(extractOutputFormat(["--target", "map-render", "map-render", "--format", "svg"])).toEqual({ argv: ["--target", "map-render", "map-render", "--file-format", "svg"], format: undefined });
	expect(() => extractOutputFormat(["explore", "search", "--query", "map-render", "--format", "svg"])).toThrow("--format: expected");
	expect(() => extractOutputFormat(["--target", "map-render", "query", "--format", "svg"])).toThrow("--format: expected");
});

it.each(["text", "human", "auto", "json", "jsonl", "toon"])("persists output.format=%s through config set", async format => {
	expect((await invoke(["config", "set", "--global", "output.format", format])).code).toBe(0);
	const configured = await invoke(["config", "current-context"]);
	expect(configured).toEqual(await invoke(["config", "current-context", "--format", format]));
});

it("projects JSON-dump player content with the same rule as author tools", async () => {
	const result = await invoke(["--actor", "hero-1", "scene"], JSON.stringify({ scene: "fixture" }));
	expect(result.code).toBe(0);
	expect(result.text.trimStart()).not.toMatch(/^(?:\{|\[)/);
	expect(result.text).toContain("fixture");
});

it.each(authorFacingToolDefinitions.map(definition => ({ definition, name: definition.name })))("never prints JSON-dump content verbatim for $name in text mode", async ({ definition }) => {
	const captured = collect({ stdoutIsTTY: false });
	const details = { ok: true, count: 3 };
	await renderAuthorResult({ content: [{ type: "text", text: JSON.stringify(details, null, 2) }], details }, false, { definition, io: createRecordIo(captured.io, "text"), publisher: {}, emitHints: false });
	expect(captured.out.join("\n").trimStart()).not.toMatch(/^(?:\{|\[)/);
	expect(captured.out.join("\n")).toContain("Count");
});

it("projects SVG tool results to inventory on a pipe without dumping the SVG text", async () => {
	const captured = collect({ stdoutIsTTY: false });
	const definition = authorFacingToolDefinitions.find(def => def.name === "spellkave_query")!;
	const details = { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', inventory: "Graph inventory" };
	await renderAuthorResult({ content: [{ type: "text", text: JSON.stringify(details) }], details }, false, { definition, io: createRecordIo(captured.io, "text"), publisher: {}, emitHints: false });
	expect(captured.out.join("\n")).toContain("Graph inventory");
	expect(captured.out.join("\n")).not.toContain("<svg");
	expect(captured.out.join("\n")).not.toContain("\u001b");
});

it.each(["json", "jsonl", "toon"])("keeps main's serialized JSON-dump tool field set in %s", async format => {
	const result = await invoke(["eval", "1 + 1", "--kind", "int", "--format", format]);
	expect(result.code).toBe(0);
	const record = (format === "toon" ? decode(result.text) : JSON.parse(result.text)) as Record<string, unknown>;
	// Main's output sink omits text only when it duplicates details. Preserve that wire shape.
	expect(Object.keys(record).sort()).toEqual(["details", "kind", "ok", "tool"]);
	expect(record).toMatchObject({ kind: "tool_result", tool: "spellkave_eval", ok: true, details: { ok: true, value: { type: "Int", value: 2 } } });
	expect(record).not.toHaveProperty("text");
});

it.each(["json", "jsonl", "toon"] as const)("keeps original text at the renderer record boundary for %s", async format => {
	const captured = collect({ stdoutIsTTY: false });
	const definition = authorFacingToolDefinitions.find(def => def.name === "spellkave_eval")!;
	const details = { ok: true, count: 3 }, text = JSON.stringify(details, null, 2);
	const sink = createRecordIo(captured.io, format), record = vi.fn();
	await renderAuthorResult({ content: [{ type: "text", text }], details }, false, { definition, io: { ...sink, record }, publisher: {}, emitHints: false });
	expect(record).toHaveBeenCalledExactlyOnceWith({ kind: "tool_result", tool: definition.name, ok: true, text, details });
});
