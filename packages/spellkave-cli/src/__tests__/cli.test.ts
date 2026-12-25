// Scripts and agents read `sk`'s stdout and exit code, so both must be
// stable: records and explicit help on stdout, diagnostics on stderr, exit 1 for a usage
// mistake (before the tool runs) and 2 when the world says no. These tests
// drive the real dispatcher for tool calls, help, config, docs and output
// formats. Offline against packages/spellkave-mechanics/fixtures; no node.
// Output contract: ADR-0002.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EXIT_IN_WORLD, EXIT_OK, EXIT_USAGE, runCli, cliReference, CORE_COMMANDS, FILE_COMMAND_NAMES } from "../cli.ts";
import { NO_WRITE_BUNDLE_MESSAGE } from "@spellkave/author-tools";

import { collect } from "./helpers.ts";
import { CORE_AREAS } from "../areas.ts";
import { authorFacingToolDefinitions, listAuthoringDocs } from "@spellkave/author-tools";
import { playerFacingToolDefinitions } from "@spellkave/host/player-tools";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const CORE_BUNDLE = fileURLToPath(new URL("./fixtures/catalog", import.meta.url));

let workspace: string;

beforeEach(() => {
	workspace = mkdtempSync(join(tmpdir(), "sk-cli-"));
	// The machine's own sk config (registered plugins, contexts) must not change a result.
	vi.stubEnv("SPELLKAVE_HOME", join(workspace, "home"));
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "");
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(workspace, { recursive: true, force: true });
	// Each case sets only what it needs; leaking either would silently
	// re-point a later case's target.
	delete process.env.SPELLKAVE_AUTHOR_LOCAL_TARGET;
	delete process.env.SPELLKAVE_AUTHOR_WORKSPACE;
});

function parseOnly(lines: string[]): Record<string, unknown> {
	expect(lines).toHaveLength(1);
	return JSON.parse(lines[0] as string) as Record<string, unknown>;
}

describe("sk dispatch", () => {
	it("reads a real bundle through the local target with no node running", async () => {
		const io = collect();
		const code = await runCli(
			["--format", "json", "--target", CORE_BUNDLE, "query", "--kind", "capability_definitions"],
			io.io,
		);

		expect(code).toBe(EXIT_OK);
		const payload = parseOnly(io.out) as {
			kind: string;
			ok: boolean;
			details: { items: { id: string }[] };
		};
		expect(payload.kind).toBe("tool_result");
		expect(payload.ok).toBe(true);
		expect(payload.details.items.map((item) => item.id)).toContain("demo/inspect");
	});

	it("accepts a tool name with or without the registry's namespace prefix", async () => {
		const bare = collect();
		const prefixed = collect();
		await runCli(["--format", "json", "--target", CORE_BUNDLE, "query", "--kind", "niche_definitions"], bare.io);
		await runCli(
			["--format", "json", "--target", CORE_BUNDLE, "spellkave_query", "--kind", "niche_definitions"],
			prefixed.io,
		);

		expect(bare.out).toEqual(prefixed.out);
	});

	it("sk tool <registry-name> matches the bare form (with and without a target)", async () => {
		for (const argsTail of [
			["query", "--kind", "capability_definitions"],
			["query", "--schema", "--kind", "entity_definitions"],
		]) {
			const globals = argsTail.includes("--schema") ? [] : ["--target", CORE_BUNDLE];
			const bare = collect();
			const explicit = collect();
			const bareCode = await runCli(["--format", "json", ...globals, ...argsTail], bare.io);
			const explicitCode = await runCli(
				["--format", "json", ...globals, "tool", `spellkave_${argsTail[0]}`, ...argsTail.slice(1)],
				explicit.io,
			);
			expect(bareCode).toBe(EXIT_OK);
			expect(explicitCode).toBe(bareCode);
			expect(explicit.out).toEqual(bare.out);
		}
	});

	it("writes an authored row into the scratch bundle", async () => {
		const io = collect();
		const code = await runCli(
			["--format", "json",
				"--workspace",
				workspace,
				"--default-bundle",
				"sk_test",
				"define_capability",
				"--id",
				"whistle",
				"--actor-kind",
				"actor",
				"--description",
				"Whistle a tune loud enough to carry across a clearing.",
			],
			io.io,
		);

		expect(code).toBe(EXIT_OK);
		expect(parseOnly(io.out).ok).toBe(true);
		expect(readFileSync(join(workspace, "manifest.toml"), "utf8")).toContain(
			'capability_id = "sk_test/whistle"',
		);
	});

	it("names the bundle a write went to, whether the call or the default gave it", async () => {
		const whistle = [
			"define_capability",
			"--id",
			"whistle",
			"--actor-kind",
			"actor",
			"--description",
			"Whistle a tune loud enough to carry across a clearing.",
		];
		const answers = [];
		for (const bundleArgs of [
			["--no-default-bundle", ...whistle, "--bundle", "sk_test"],
			["--default-bundle", "sk_test", ...whistle],
		]) {
			const io = collect();
			const scratch = mkdtempSync(join(workspace, "scratch-"));
			expect(await runCli(["--format", "json", "--workspace", scratch, ...bundleArgs], io.io)).toBe(EXIT_OK);
			answers.push(parseOnly(io.out));
		}
		expect(answers[0]).toMatchObject({ ok: true, details: { bundle: "sk_test", capability_id: "sk_test/whistle" } });
		expect(answers[1]).toEqual(answers[0]);

		const refused = collect();
		expect(await runCli(["--format", "json", "--workspace", workspace, "--no-default-bundle", ...whistle], refused.io)).not.toBe(EXIT_OK);
		expect(parseOnly(refused.out)).toMatchObject({
			kind: "error",
			message: `spellkave_define_capability: ${NO_WRITE_BUNDLE_MESSAGE}`,
		});
	});

	// Deliberately a bundle directory that does NOT exist yet: authoring a new
	// mod from nothing is the CLI's real entry case, and it is the path that
	// `createLocalAuthorTarget`'s fresh-root leniency exists to serve.
	it("bootstraps a new bundle from an empty target directory", async () => {
		const target = join(workspace, "target");
		const scratch = join(workspace, "scratch");

		const authored = collect();
		expect(
			await runCli(
				["--format", "json",
					"--workspace",
					scratch,
					"--target",
					target,
					"--fixtures-root",
					join(REPO_ROOT, "archive/world-fixtures"),
					"--default-bundle",
					"sk_test",
					"define_capability",
					"--id",
					"whistle",
					"--actor-kind",
					"actor",
					"--description",
					"Whistle a tune loud enough to carry across a clearing.",
				],
				authored.io,
			),
		).toBe(EXIT_OK);

		const flushed = collect();
		const code = await runCli(
			["--format", "json",
				"--workspace",
				scratch,
				"--target",
				target,
				"--fixtures-root",
				join(REPO_ROOT, "archive/world-fixtures"),
				"apply_manifest_delta",
				"--toml",
				readFileSync(join(scratch, "manifest.toml"), "utf8"),
			],
			flushed.io,
		);

		expect(code).toBe(EXIT_OK);
		expect(readFileSync(join(target, "manifest.toml"), "utf8")).toContain(
			'capability_id = "sk_test/whistle"',
		);
	});
});

describe("sk exit codes", () => {
	it("reports an unknown tool as usage", async () => {
		const io = collect();
		const code = await runCli(["--format", "json", "definitely_not_a_tool"], io.io);

		expect(code).toBe(EXIT_USAGE);
		const payload = parseOnly(io.out);
		expect(payload.kind).toBe("error");
		expect(payload.scope).toBe("usage");
	});

	it("reports a schema violation as usage, before the tool ever runs", async () => {
		const io = collect();
		// `actor_kind` and `description` are required by the schema.
		const code = await runCli(["--format", "json", "--workspace", workspace, "define_capability", "--id", "x"], io.io);

		expect(code).toBe(EXIT_USAGE);
		expect(parseOnly(io.out).scope).toBe("usage");
	});

	it("names the refused field when a value breaks the schema", async () => {
		const io = collect();
		const code = await runCli(
			["--format", "json", "--workspace", workspace, "place", "--as", "entity", "--kind", "item", "--at", "x/y/z", "--count", "0"],
			io.io,
		);

		expect(code).toBe(EXIT_USAGE);
		expect(parseOnly(io.out).message).toContain("/count must be >= 1");
	});

	it("reports an unwired connected tool as usage, naming the remedy", async () => {
		const io = collect();
		const code = await runCli(
			["--format", "json", "--no-target", "apply_manifest_delta", "--toml", "irrelevant"],
			io.io,
		);

		expect(code).toBe(EXIT_USAGE);
		expect(parseOnly(io.out).message).toContain("--target");
	});

	// #2004: `--target ""` used to fall through to `resolve("")` — silently the
	// CURRENT WORKING DIRECTORY, with no diagnostic. The shared
	// `resolveLocalAuthorTarget` helper (`@spellkave/author-tools/node/authoring`) now
	// rejects a blank directory loudly instead.
	it("reports --target '' as usage instead of silently targeting the cwd", async () => {
		const io = collect();
		const code = await runCli(["--format", "json", "--target", "", "query", "--kind", "capability_definitions"], io.io);

		expect(code).toBe(EXIT_USAGE);
		const payload = parseOnly(io.out);
		expect(payload.scope).toBe("usage");
		expect(payload.message).toContain("--target");
	});

	it("reports a validator rejection as in-world, with diagnostics", async () => {
		const io = collect();
		const code = await runCli(
			["--format", "json",
				"--workspace",
				workspace,
				"--default-bundle",
				"sk_test",
				"write_rows",
				"--kind",
				"affordance_templates",
				"--rows",
				JSON.stringify([
					{
						template_id: "sk_test/x",
						bundle_id: "sk_test",
						capability_id: "sk_test/missing",
						display_name: "X",
						locality_class: "",
						niche_id: "sk_test/missing",
						outcome_template_id: "sk_test/missing",
						predicate_bool: false,
						// Not a predicate — the wasm validator refuses it.
						predicate_source: "true",
						accepts_global_storm: false,
					},
				]),
			],
			io.io,
		);

		expect(code).toBe(EXIT_IN_WORLD);
		const payload = parseOnly(io.out) as {
			ok: boolean;
			details: { diagnostics: { code: string; severity: string }[] };
		};
		expect(payload.ok).toBe(false);
		expect(payload.details.diagnostics.some((d) => d.severity === "fatal")).toBe(true);
	});
});

describe("sk help", () => {
	it("treats a bare invocation as a successful, guided starting point on stdout", async () => {
		const io = collect();
		const code = await runCli(["--workspace", "scratch", "--target", "bundle", "--default-bundle", "demo"], io.io);

		expect(code).toBe(EXIT_OK);
		expect(io.err).toEqual([]);
		const text = io.out.join("\n");
		const lines = text.split("\n");
		expect(lines[0]).toMatch(/^sk \S+ at \S+ — /);
		expect(lines[1]).toBe("Context: workspace scratch · target bundle · bundle demo · player sessions none");
		expect(text).toContain("# Spellkave CLI skill");
		expect(text).toContain("`sk docs first-life`");
		for (const area of ["start", "build", "play", "query", "worlds", "fix", "client"]) expect(text).toContain(`sk area ${area}`);
		expect(text).not.toContain("<!-- sk:areas -->");
		expect(text).toContain("--format json");
		expect(lines.length).toBeLessThanOrEqual(55);
	});

	it("keeps SKILL.md within Anthropic's skill limits, with the area table only as a live marker", () => {
		const skill = readFileSync(fileURLToPath(new URL("../../skill/SKILL.md", import.meta.url)), "utf8");
		const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill);
		expect(front).not.toBeNull();
		const [, name, description] = front!;
		expect(name).toMatch(/^[a-z0-9-]{1,64}$/);
		expect(name).not.toMatch(/anthropic|claude/);
		expect(description!.length).toBeLessThanOrEqual(1024);
		expect(description).not.toMatch(/<|>|\b(I|you|You)\b/);
		expect(skill.split("\n").length).toBeLessThan(500);
		expect(skill).toContain("<!-- sk:areas -->");
		for (const area of CORE_AREAS) expect(skill, area.id).not.toContain(area.summary);
	});

	it("names only commands, areas and pages that exist in SKILL.md", () => {
		const skill = readFileSync(fileURLToPath(new URL("../../skill/SKILL.md", import.meta.url)), "utf8");
		const known = new Set<string>([
			...CORE_COMMANDS, ...FILE_COMMAND_NAMES, "docs",
			...[...authorFacingToolDefinitions, ...playerFacingToolDefinitions].map((def) => def.name.replace(/^spellkave_/, "")),
		]);
		const pages = new Set(listAuthoringDocs().map((doc) => doc.id));
		const commands = [...skill.matchAll(/(?:`|\$ )sk ([^`\n]*)/g)].map((match) => match[1]!.trim());
		expect(commands.length).toBeGreaterThan(10);
		for (const command of commands) {
			const [verb, first] = command.split(/\s+/);
			expect(known.has(verb!), command).toBe(true);
			if (verb === "area" && first && !first.startsWith("<")) expect(CORE_AREAS.map((area) => area.id), command).toContain(first);
			if (verb === "docs" && first && !first.startsWith("-") && !first.startsWith("<")) expect(pages.has(first), command).toBe(true);
		}
	});

	it("names the agent skill first in sk help", async () => {
		const io = collect();
		expect(await runCli(["help"], io.io)).toBe(EXIT_OK);
		expect([...io.out, ...io.err][0]).toMatch(/^Agents: run plain `sk` first\./);
	});

	it("prints the bare overview as one JSON record on stdout", async () => {
		const io = collect();
		const code = await runCli(["--format", "json", "--workspace", "scratch"], io.io);

		expect(code).toBe(EXIT_OK);
		expect(io.err).toEqual([]);
		const record = JSON.parse(io.out.join("\n")) as { kind: string; new_here: string; context: { workspace: { value: string } }; areas: { id: string; open: string; source: string }[] };
		expect(record.kind).toBe("overview");
		expect(record.new_here).toBe("sk docs first-life");
		expect(record.context.workspace.value).toBe("scratch");
		expect(record.areas.map((area) => area.id)).toEqual(["start", "build", "play", "query", "worlds", "fix", "client"]);
		expect(record.areas[0]).toEqual(expect.objectContaining({ open: "sk area start", source: "core" }));
	});

	it("prints explicit help on stdout without stderr diagnostics", async () => {
		const io = collect();
		const code = await runCli(["--format", "json", "help"], io.io);

		expect(code).toBe(EXIT_OK);
		expect(io.err).toEqual([]);
		expect(io.out.join("\n")).toContain("registry-driven");
	});

	it("renders one tool's flags from its schema", async () => {
		const io = collect();
		await runCli(["--format", "json", "help", "define_capability"], io.io);

		const text = io.out.join("\n");
		expect(text).toContain("--actor-kind");
		expect(text).toContain("(required)");
	});

	it("sorts navigational command groups alphabetically", async () => {
		const io = collect();
		await runCli(["--format", "json", "help"], io.io);

		const text = io.out.join("\n");
		expect(text.indexOf("apply_manifest_delta")).toBeLessThan(text.indexOf("author_place"));
		expect(text.indexOf("map-inspect")).toBeLessThan(text.indexOf("map-render"));
	});
});

describe("static CLI reference", () => {
	it("covers core, file and registry command groups", () => {
		const reference = cliReference();
		expect(reference.core.map(({ title }) => title.split(" ")[0])).toEqual(expect.arrayContaining([...CORE_COMMANDS]));
		expect(reference.files.map(({ title }) => title)).toEqual([...FILE_COMMAND_NAMES].sort());
		expect(reference.author.some(({ title }) => title === "spellkave_define_modifier_target")).toBe(true);
		expect(reference.player.some(({ title }) => title === "spellkave_scene_detail")).toBe(true);
		expect(reference.exitCodes.map(([code]) => code)).toEqual([0, 1, 2, 3, 4]);
	});

	it("matches built-in help emitted by the real dispatcher", async () => {
		const reference = cliReference();
		for (const title of ["config", "session stop", "grants restore", "explore search", "validate"]) {
			const io = collect();
			expect(await runCli(["--format", "json", "help", ...title.split(" ")], io.io)).toBe(EXIT_OK);
			const topic = [...reference.core, ...reference.files].find((item) => item.title === title);
			expect(topic?.lines).toEqual(io.out);
			expect(io.err).toEqual([]);
		}
		const io = collect();
		await runCli(["--format", "json", "help"], io.io);
		expect(io.out.join("\n")).toContain(reference.globalOptions);
	});
});

describe("sk config", () => {
	it("treats a bare config command as show", async () => {
		const bare = collect();
		const explicit = collect();

		await runCli(["--format", "json", "config"], bare.io);
		await runCli(["--format", "json", "config", "show"], explicit.io);

		expect(bare.out).toEqual(explicit.out);
	});

	it("accepts output format after config", async () => {
		const io = collect();
		expect(await runCli(["config", "show", "--format", "text"], io.io)).toBe(EXIT_OK);
		expect(io.out.join("\n")).toContain("output.format");
	});

	it("shows common changes after a human-readable config", async () => {
		const io = collect({ stdoutIsTTY: true, stdoutColumns: 100 });
		const code = await runCli(["config"], io.io);

		expect(code).toBe(EXIT_OK);
		const text = io.out.join("\n").replace(/\s+/g, " ");
		expect(text).toContain("Use another bundle once:");
		expect(text).toContain(
			"sk --target ./adventure/manifest.toml inspect",
		);
		expect(text).toContain(
			"sk config set --project author.target ./adventure/manifest.toml",
		);
		expect(text).toContain("sk config set --global output.format text");
	});

	it("shows built-in defaults when no project config is present", async () => {
		// Project `.spellkave/config.toml` is gitignored (optional overlay);
		// CI and a clean clone use built-ins unless the operator copies
		// config.example.toml or sets XDG globals.
		const io = collect();
		const code = await runCli(["--format", "json", "--no-target", "--no-default-bundle", "config", "show"], io.io);

		expect(code).toBe(EXIT_OK);
		const payload = parseOnly(io.out) as {
			kind: string;
			values: Array<{ key: string; value: string; source: string }>;
		};
		expect(payload.kind).toBe("config");
		expect(payload.values).toContainEqual({
			key: "author.target",
			value: "none",
			source: "flag",
		});
	});

	it("lets an explicit invocation opt out of configured author defaults", async () => {
		const io = collect();
		await runCli(["--format", "json", "--no-target", "--no-default-bundle", "config", "show"], io.io);

		const payload = parseOnly(io.out) as {
			values: Array<{ key: string; value: string; source: string }>;
		};
		expect(payload.values).toContainEqual({
			key: "author.target",
			value: "none",
			source: "flag",
		});
		expect(payload.values).toContainEqual({
			key: "author.default-bundle",
			value: "none",
			source: "flag",
		});
	});
});

describe("sk docs shell ergonomics", () => {
	it("names the plugin page route when an id is unknown", async () => {
		const io = collect();
		expect(await runCli(["docs", "node-lifecycle"], io.io)).not.toBe(EXIT_OK);
		expect([...io.out, ...io.err].join("\n")).toContain("A plugin's pages open with sk area <plugin> --page <id>");
	});

	it("accepts an exact doc id positionally with an explicit machine envelope", async () => {
		const io = collect();
		const code = await runCli(["--format", "jsonl", "docs", "onramp"], io.io);

		expect(code).toBe(EXIT_OK);
		const payload = JSON.parse(io.out[0] as string) as {
			details: { shape: string; doc: { rel: string; title: string } };
		};
		expect(payload.details.shape).toBe("doc");
		expect(payload.details.doc.rel).toBe("onramp");
	});

	it.each([
		"evidence/auth-56-installed-cli",
		"evidence/auth-56-hosted-mcp",
		"evidence/auth-56-hosted-mcp-transcript",
	])("keeps maintainer record %s outside CLI docs", async (id) => {
		const io = collect();
		const code = await runCli(["--format", "jsonl", "docs", id], io.io);
		expect(code).toBe(2);
		const payload = JSON.parse(io.out[0] as string);
		expect(payload.details).toMatchObject({ ok: false, error: "unknown_doc", doc: null });
		expect(payload.details.ids).not.toContain(id);
		expect(payload.details.ids.length).toBeLessThanOrEqual(5);
		expect(JSON.stringify(payload)).toContain("Nearest:");
	});

	it("shows copyable next calls after the human index", async () => {
		const io = collect({ stdoutIsTTY: true, stdoutColumns: 100 });
		const code = await runCli(["docs"], io.io);

		expect(code).toBe(EXIT_OK);
		const text = io.out.join("\n");
		const json = collect();
		expect(await runCli(["--format", "json", "docs"], json.io)).toBe(EXIT_OK);
		const { details } = JSON.parse(json.out[0]!) as {
			details: { index_form: string; total: number; ids: string[]; groups?: string[] };
		};
		expect(text).toContain(`${details.total} docs`);
		const headers: Record<string, string> = {
			full: "id | title | kind | summary", short: "id | title | kind | summary",
			titles: "id | title", ids: "id",
		};
		expect([...Object.keys(headers), "groups", "count"]).toContain(details.index_form);
		if (headers[details.index_form]) expect(text.split("\n")).toContain(headers[details.index_form]);
		const visible = details.index_form === "groups" ? details.groups?.[0] : details.ids[0];
		if (visible) expect(text).toContain(visible);
		expect(text).toContain("Next:");
		expect(text).toContain("sk docs first-life");
	});
});

describe("sk output formats", () => {
	it("renders human output automatically for an interactive stdout", async () => {
		const io = collect({ stdoutIsTTY: true, stdoutColumns: 72 });

		const code = await runCli(["skill", "path"], io.io);

		expect(code).toBe(EXIT_OK);
		expect(() => JSON.parse(io.out.join("\n"))).toThrow();
		expect(io.out.join("\n")).toContain("Path");
		expect(io.out.join("\n")).toContain("SKILL.md");
	});

	it("forces human output for a non-interactive stdout", async () => {
		const io = collect({ stdoutIsTTY: false, stdoutColumns: 72 });

		const code = await runCli(["--format=human", "skill", "path"], io.io);

		expect(code).toBe(EXIT_OK);
		expect(io.out.join("\n")).toContain("Path");
		expect(io.out[0]).not.toMatch(/^\{/);
	});

	it("forces canonical JSONL for a TTY and matches the json alias", async () => {
		const automatic = collect({ stdoutIsTTY: false });
		const forced = collect({ stdoutIsTTY: true });

		await runCli(["--format", "json", "skill", "path"], automatic.io);
		await runCli(["--format", "jsonl", "skill", "path"], forced.io);

		expect(forced.out).toEqual(automatic.out);
		expect(parseOnly(forced.out).kind).toBe("skill_path");
	});

	it("rejects an unsupported format before invoking the requested tool", async () => {
		const io = collect();
		let connected = false;
		const connectLive = async () => {
			connected = true;
			throw new Error("must not connect");
		};

		const code = await runCli(
			["--format", "yaml", "--live", "apply_manifest_delta", "--toml", "irrelevant"],
			io.io,
			connectLive,
		);

		expect(code).toBe(EXIT_USAGE);
		expect(connected).toBe(false);
		expect(io.err.join("\n")).toContain("text, json, jsonl, or toon");
		expect(io.out).toEqual([]);
	});
});
