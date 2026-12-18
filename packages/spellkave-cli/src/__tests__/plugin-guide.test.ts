// Executes the claims of docs/cli-plugin/index.md: the manifest example follows
// the peer policy and covers the current SDK, and a plugin built the way the
// guide describes ships doc pages that sk area lists, groups and prints.
import { readFileSync } from "node:fs";
import { defineGroup, definePlugin, operationVerb, PluginContractError, validatePlugin } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
import { expect, it, vi } from "vitest";
import { EXIT_OK, EXIT_USAGE, runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

const guide = readFileSync(new URL("../../../../docs/cli-plugin/index.md", import.meta.url), "utf8");
const sdkVersion = (JSON.parse(readFileSync(new URL("../../../../package.json", import.meta.url), "utf8")) as { version: string }).version;

type Version = [number, number, number];
const parse = (value: string): Version => {
	const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
	if (!match) throw new Error(`not an exact version: ${value}`);
	return [Number(match[1]), Number(match[2]), Number(match[3])];
};
const compare = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
function satisfies(version: string, range: string): boolean {
	const match = /^>=(\S+) <(\S+)$/.exec(range);
	if (!match) throw new Error(`guide ranges use ">=low <high": ${range}`);
	const v = parse(version);
	return compare(v, parse(match[1]!)) >= 0 && compare(v, parse(match[2]!)) < 0;
}

it("shows a manifest whose SDK imports are peers that cover the current SDK", () => {
	const block = /```json config\n([\s\S]*?)\n```/.exec(guide);
	expect(block, "guide keeps its json config example").not.toBeNull();
	const manifest = JSON.parse(block![1]!) as Record<string, Record<string, string> | undefined>;
	const peers = manifest.peerDependencies ?? {};
	const sdkPeers = Object.keys(peers).filter((name) => name.startsWith("@spellkave/"));
	expect(sdkPeers).toContain("@spellkave/cli-plugin");
	expect(Object.keys(manifest.dependencies ?? {}).filter((name) => name.startsWith("@spellkave/"))).toEqual([]);
	for (const name of sdkPeers) {
		expect(satisfies(sdkVersion, peers[name]!), `${name} ${peers[name]} covers SDK ${sdkVersion}`).toBe(true);
		const pinned = manifest.devDependencies?.[name];
		expect(pinned, `${name} has a development pin`).toBeDefined();
		expect(satisfies(pinned!, peers[name]!), `${name} pin ${pinned} lies inside ${peers[name]}`).toBe(true);
	}
});

it("ships doc pages that sk area lists, groups and prints as the guide says", async () => {
	for (const phrase of ["`sk area <group>`", "`--group <kind>`", "`--page <id>`", "`sk help <group> <command>`"]) expect(guide).toContain(phrase);
	const operation = defineOperation({ world: "none", name: "start", description: "Start one example", parameters: Type.Object({}), async run() { return { kind: "ok" as const, value: "unused" }; } });
	const build = (group: string, docs?: Parameters<typeof definePlugin>[0]["docs"]) => definePlugin({
		package: `@example/${group}`,
		...(docs ? { docs } : {}),
		root: defineGroup({ name: group, description: `Example ${group} commands`, children: [operationVerb(operation)] }),
	});
	const documented = build("guided", [
		{ id: "guided-start", title: "Start a guided world", summary: "First steps", kind: "guide", body: "# Start a guided world\n\nRun sk guided start." },
		{ id: "guided-flags", title: "Every flag", summary: "All flags", kind: "reference", body: "# Every flag" },
	]);
	const plugins = { entries: [{ package: "@example/guided", group: "guided" }, { package: "@example/bare", group: "bare" }], load: vi.fn(async (name: string) => ({ default: name === "@example/bare" ? build("bare") : documented })) };
	const run = async (argv: string[]) => {
		const io = collect();
		const code = await runCli(argv, io.io, undefined, undefined, { plugins });
		return { code, text: io.out.join("\n") };
	};

	const view = await run(["--format", "json", "area", "guided"]);
	expect(view.code).toBe(EXIT_OK);
	const groups = (JSON.parse(view.text) as { groups: { group: string }[] }).groups.map((entry) => entry.group).sort();
	expect(groups).toEqual(["guide", "reference"]);
	const listing = JSON.parse((await run(["--format", "json", "area", "guided", "--group", "reference"])).text) as { pages: { id: string }[] };
	expect(listing.pages.map((page) => page.id)).toEqual(["guided-flags"]);
	const page = await run(["area", "guided", "--page", "guided-start"]);
	expect(page.code).toBe(EXIT_OK);
	expect(page.text).toContain("Run sk guided start.");

	const bare = await run(["area", "bare"]);
	expect(bare.code).toBe(EXIT_OK);
	expect(bare.text).toContain("ships no doc pages. Run sk help bare <command>");
	expect((await run(["area", "bare", "--page", "guided-start"])).code).toBe(EXIT_USAGE);
});

it("enforces the page id rule the guide states", () => {
	expect(guide).toMatch(/`id` \(lowercase\s+letters, digits and hyphens, starting with a letter\)/);
	const root = defineGroup({ name: "ids", description: "Ids", children: [operationVerb(defineOperation({ world: "none", name: "noop", description: "No-op", parameters: Type.Object({}), async run() { return { kind: "ok" as const, value: "unused" }; } }))] });
	const page = (id: string) => ({ id, title: "T", summary: "S", body: "B" });
	expect(() => validatePlugin("@example/ids", definePlugin({ package: "@example/ids", root, docs: [page("ok-page-2")] }))).not.toThrow();
	for (const id of ["Upper", "under_score", "2-leading-digit"]) {
		expect(() => validatePlugin("@example/ids", { ...definePlugin({ package: "@example/ids", root }), docs: [page(id)] }), id).toThrow(PluginContractError);
	}
});
