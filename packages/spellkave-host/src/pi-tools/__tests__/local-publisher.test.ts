import { createAuthorFacingBoundTools, NO_WRITE_BUNDLE_MESSAGE } from "@spellkave/author-tools";
import { describe, expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { WorldBinding } from "../../world-binding.ts";
import { createLocalPublisherPiTools, type PiToolDefinition } from "../index.ts";

function fixture(url = "http://127.0.0.1:14385") {
	let publisher = true;
	const world = { binding: { url, db: "empty" }, signal: new AbortController().signal,
		assertOpen: vi.fn(), session: { readsAsPublisher: false, get readsAsWorldAdmin() { return publisher; } },
		run: async <T>(work: () => Promise<T>) => work() } as unknown as WorldBinding;
	const tools = new Map<string, PiToolDefinition>();
	const pi = { registerTool: (tool: PiToolDefinition) => { tools.set(tool.name, tool); }, setActiveTools: vi.fn() };
	let scratch: string | null = null;
	const author = { workspace: { readToml: () => scratch, writeToml: (text: string) => { scratch = text; return "memory"; } } };
	const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
	return { world, pi, tools, author, invocation, revoke: () => { publisher = false; } };
}

describe("explicit local publisher mode", () => {
	it("unlocks the full author roster for a hosted owner with scoped reads", () => {
		const f = fixture("https://example.com");
		const names = createLocalPublisherPiTools(f.pi, { ...f, enabled: true }).refresh();
		expect(names).toContain("spellkave_define_bundle");
		expect(f.world.session.readsAsPublisher).toBe(false);
	});
	it("requires opt-in and authenticated publisher status", () => {
		const f = fixture();
		expect(() => createLocalPublisherPiTools(f.pi, { ...f, enabled: false as never })).toThrow("local_publisher_disabled");
		f.revoke();
		expect(() => createLocalPublisherPiTools(f.pi, { ...f, enabled: true })).toThrow("you do not own this world; ask the operator to assign you as owner");
	});
	it("names the bundle a write went to and refuses a write without one", async () => {
		const f = fixture(); createLocalPublisherPiTools(f.pi, { ...f, enabled: true }).refresh();
		const tool = f.tools.get("spellkave_define_resource")!;
		const written = await tool.execute("hp", { bundle: "pi_pack", id: "hp", min_value: 0, max_value: 10 });
		expect(written.details).toMatchObject({ ok: true, bundle: "pi_pack", resource_definition_id: "pi_pack/hp" });
		await expect(tool.execute("mana", { id: "mana", min_value: 0, max_value: 10 }))
			.rejects.toThrow(`spellkave_define_resource: ${NO_WRITE_BUNDLE_MESSAGE}`);
	});
	it("passes condition vocabulary refusals through the publisher wrapper", async () => {
		const f = fixture(); createLocalPublisherPiTools(f.pi, { ...f, enabled: true }).refresh();
		const tool = f.tools.get("spellkave_define_condition")!;
		await expect(tool.execute("missing", { bundle: "pi_pack", id: "held" }))
			.rejects.toThrow(/stacking_rule.*own bundle.*inline.*stacking/);
		await expect(tool.execute("missing-policy", { bundle: "pi_pack", id: "held", stacking_rule: "pi_pack/single" }))
			.rejects.toThrow(/remove_time_policy.*own bundle.*inline.*remove_policy/);
		expect(f.author.workspace.readToml()).toBeNull();
	});

	it("runs canonical author schemas and denies a cached definition after revocation", async () => {
		const f = fixture(); const adapter = createLocalPublisherPiTools(f.pi, { ...f, enabled: true });
		const names = adapter.refresh(); expect(names).toContain("spellkave_define_bundle"); expect(names).not.toContain("spellkave_move");
		const tool = f.tools.get("spellkave_define_bundle")!;
		const result = await tool.execute("one", { bundle_id: "genesis", display_name: "Genesis", version: "1.0.0", depends_on: [] });
		expect(result.content.length).toBeGreaterThan(0);
		expect(f.author.workspace.readToml()).toContain("genesis");
		f.revoke();
		await expect(tool.execute("two", {})).rejects.toThrow("you do not own this world; ask the operator to assign you as owner");
	});
	it.each([
		["spellkave_explain", { kind: "table", id: "entity" }],
		["spellkave_explain", { kind: "reducer", id: "r_manipulate" }],
		["spellkave_explain", { kind: "view", id: "no_such_view" }],
		["spellkave_explain", { kind: "reducer", id: "r_apply_bundle_scoped", full: true }],
		["spellkave_query", { schema: true, kind: "entities,actors" }],
		["spellkave_query", { schema: true, kind: "entities,entitis" }],
	])("passes %s %j through as the tool answers it", async (name, args) => {
		const f = fixture(); createLocalPublisherPiTools(f.pi, { ...f, enabled: true }).refresh();
		const viaPi = await f.tools.get(name)!.execute("pi", args);
		const direct = await createAuthorFacingBoundTools(f.author, f.invocation).find(t => t.name === name)!.execute("direct", args as never) as { content: unknown; details: unknown };
		expect(viaPi.details).toEqual(direct.details);
		expect(viaPi.content).toEqual(direct.content);
	});
});
