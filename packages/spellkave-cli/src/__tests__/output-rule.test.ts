import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "@toon-format/toon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authorFacingToolDefinitions } from "@spellkave/author-tools";
import { playerFacingToolDefinitions } from "@spellkave/host/player-tools";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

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
async function invoke(argv: string[]) {
	const capture = collect({ stdoutIsTTY: false });
	const connect = vi.fn(async () => { throw new Error("must not connect"); });
	const code = await runCli(argv, capture.io, connect, connect, {
		plugins: { entries: [], load: vi.fn() },
		openPlayerSession: async () => ({
			invoke: async () => ({ id: 1, ok: true, result: { content: [{ type: "text", text: "Shared player text" }], details: { scene: "fixture" } } }),
			close() {},
		}),
	});
	expect(connect).not.toHaveBeenCalled();
	return { code, text: capture.out.join("\n"), content: capture.out[0] };
}

describe.each(commands.map(command => ({ command, name: command.join(" ") })))("output rule: $name", ({ command }) => {
	it("defaults to text without a TTY", async () => {
		expect(await invoke(command)).toEqual(await invoke(["--format", "text", ...command]));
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
		const withoutFormatFlag = (value: typeof before) => ({ ...value,
			text: value.text.replace(/--format (?:text|human|auto|json|jsonl|toon) /g, ""),
			content: value.content?.replace(/--format (?:text|human|auto|json|jsonl|toon) /g, ""),
		});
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

it("prints author content without a CLI projection", async () => {
	const text = await invoke(["eval", "1 + 1", "--kind", "int"]);
	const json = await invoke(["eval", "1 + 1", "--kind", "int", "--format", "json"]);
	expect(JSON.parse(text.content!)).toEqual(JSON.parse(json.text).details);
});

it.each(["text", "human", "auto", "json", "jsonl", "toon"])("persists output.format=%s through config set", async format => {
	expect((await invoke(["config", "set", "--global", "output.format", format])).code).toBe(0);
	const configured = await invoke(["config", "current-context"]);
	expect(configured).toEqual(await invoke(["config", "current-context", "--format", format]));
});
