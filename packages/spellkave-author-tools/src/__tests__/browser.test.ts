import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { describe, expect, it, vi } from "vitest";

import { BROWSER_AUTHOR_TOOL_NAMES, createBrowserAuthorFacingBoundTools } from "../browser.ts";

describe("browser AUTHOR capability policy", () => {
	it("omits every contract that requires a Node-only execution capability", () => {
		const tools = createBrowserAuthorFacingBoundTools({
			workspace: { readToml: () => null, writeToml: () => "browser-memory" },
		}, authorInvocation());

		expect(tools.map((tool) => tool.name)).toEqual(
			BROWSER_AUTHOR_TOOL_NAMES.filter(
				(name) =>
					name !== "spellkave_apply_manifest_delta" &&
					name !== "spellkave_can_i" &&
					name !== "spellkave_applyset_apply",
			),
		);
		expect(tools.map((tool) => tool.name)).not.toContain("spellkave_can_i");
		expect(BROWSER_AUTHOR_TOOL_NAMES).not.toContain("spellkave_map_graph");
		expect(BROWSER_AUTHOR_TOOL_NAMES).not.toContain("spellkave_attach_map_layer");
		expect(BROWSER_AUTHOR_TOOL_NAMES).not.toContain("spellkave_export");
		expect(BROWSER_AUTHOR_TOOL_NAMES).not.toContain("spellkave_diff");
		expect(tools.map((tool) => tool.name)).not.toContain("spellkave_apply_manifest_delta");
		expect(
			createBrowserAuthorFacingBoundTools({
				workspace: { readToml: () => null, writeToml: () => "browser-memory" },
				applyDelta: async () => ({ ok: true }),
			}, authorInvocation()).map((tool) => tool.name),
		).toContain("spellkave_apply_manifest_delta");
	});
	it("binds the connected admission probe only when its live port is supplied", () => {
		const tools = createBrowserAuthorFacingBoundTools({
			workspace: { readToml: () => null, writeToml: () => "browser-memory" },
			canI: {
				resolveAuthoredEntity: async () => null,
				probe: async () => ({ kind: "refused_caller" }),
			},
		}, authorInvocation());
		expect(tools.map((tool) => tool.name)).toContain("spellkave_can_i");
	});
	it("offers the portable applyset tool only with its world port and refuses browser-local paths", async () => {
		const workspace = { readToml: () => null, writeToml: () => "browser-memory" };
		const absent = createBrowserAuthorFacingBoundTools({ workspace }, authorInvocation());
		expect(absent.map((tool) => tool.name)).not.toContain("spellkave_applyset_apply");
		const readApplyset = vi.fn(async () => null);
		const applyBundle = vi.fn(async () => ({ ok: true as const }));
		const present = createBrowserAuthorFacingBoundTools({
			workspace,
			applyset: {
				readApplyset,
				applyBundle,
				rootPathFor: (path) => path,
			},
		}, authorInvocation());
		const tool = present.find((tool) => tool.name === "spellkave_applyset_apply");
		expect(tool).toBeDefined();
		for (const dry_run of [true, false]) {
			await expect(tool!.execute("browser-path", { dir: "gateway/manifest.toml", dry_run })).rejects.toThrow(
				"hosted authoring requires source",
			);
		}
		expect(readApplyset).not.toHaveBeenCalled();
		expect(applyBundle).not.toHaveBeenCalled();
	});
});

function authorInvocation() { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal }; }
