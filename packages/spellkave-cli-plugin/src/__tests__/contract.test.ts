import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
import { describe, expect, it, vi } from "vitest";

import {
	defineGroup,
	definePlugin,
	defineVerb,
	PluginContractError,
	PLUGIN_CONTRACT_VERSION,
	validatePlugin,
	verbPaths,
} from "../index.ts";

const hello = defineVerb({ operation: defineOperation({
	world: "none", name: "hello", description: "Greets someone.",
	parameters: Type.Object({ name: Type.String() }),
	async run(params) { return { kind: "ok", value: `hello ${params.name}` }; },
}) });

const plugin = definePlugin({
	package: "@example/demo",
	root: defineGroup({
		name: "demo",
		description: "Demo group.",
		children: [hello, defineGroup({ name: "inner", description: "Nested.", children: [hello] })],
	}),
});

it("definePlugin stamps the SDK contract without mutating its input", () => {
	const definition = { package: "@example/demo", root: plugin.root };
	const stamped = definePlugin(definition);
	expect(stamped.contractVersion).toBe(PLUGIN_CONTRACT_VERSION);
	expect(stamped).not.toBe(definition);
	expect(definition).not.toHaveProperty("contractVersion");
});

describe("validatePlugin", () => {
	it("accepts a module namespace with a default export", () => {
		expect(validatePlugin("@example/demo", { default: plugin })).toBe(plugin);
	});

	it("names the package when the default export is missing", () => {
		expect(() => validatePlugin("@example/demo", { other: 1 })).toThrow(
			/sk plugin @example\/demo: default export is not a plugin object/,
		);
	});

	it("rejects a package mismatch", () => {
		expect(() => validatePlugin("@example/other", plugin)).toThrow(PluginContractError);
	});

	it("rejects legacy schema/status verbs with a migration diagnostic", () => {
		const run = vi.fn(async () => 0);
		const broken = {
			package: "@example/demo",
			root: {
				kind: "group",
				name: "demo",
				description: "d",
				children: [{ kind: "verb", name: "x", description: "d", parameters: {}, run }],
			},
		};
		expect(() => validatePlugin("@example/demo", broken)).toThrow(/@example\/demo:.*operationVerb\(defineOperation/);
		expect(run).not.toHaveBeenCalled();
	});

	it("rejects duplicate child names", () => {
		const broken = {
			...plugin,
			root: { ...plugin.root, children: [hello, hello] },
		};
		expect(() => validatePlugin("@example/demo", broken)).toThrow(/duplicate child hello/);
	});

	it("accepts a default that names a child verb and rejects one that does not", () => {
		const withDefault = { ...plugin, root: { ...plugin.root, default: "hello" } };
		expect(validatePlugin("@example/demo", withDefault).root.default).toBe("hello");
		const toGroup = { ...plugin, root: { ...plugin.root, default: "inner" } };
		expect(() => validatePlugin("@example/demo", toGroup)).toThrow(
			/default "inner" must name a child verb/,
		);
		const missing = { ...plugin, root: { ...plugin.root, default: "nope" } };
		expect(() => validatePlugin("@example/demo", missing)).toThrow(/must name a child verb/);
	});

	it("rejects a root that is a verb", () => {
		expect(() =>
			validatePlugin("@example/demo", { package: "@example/demo", root: hello }),
		).toThrow(/root must be a group/);
	});

	it("rejects names that are not lowercase kebab-case", () => {
		const broken = { ...plugin, root: { ...plugin.root, name: "Demo" } };
		expect(() => validatePlugin("@example/demo", broken)).toThrow(/name must match/);
	});
});

describe("verbPaths", () => {
	it("lists every verb with its full path", () => {
		expect(verbPaths(plugin.root)).toEqual([
			["demo", "hello"],
			["demo", "inner", "hello"],
		]);
	});
});

describe("plugin doc pages", () => {
	const root = defineGroup({ name: "docs-demo", description: "Demo", children: [] });
	const page = { id: "start", title: "Start", summary: "First steps", body: "# Start" };
	it("accepts a plugin without docs and one with valid pages", () => {
		expect(validatePlugin("@example/docs-demo", { package: "@example/docs-demo", root }).docs).toBeUndefined();
		expect(validatePlugin("@example/docs-demo", { package: "@example/docs-demo", root, docs: [page, { ...page, id: "ref", kind: "reference" }] }).docs).toHaveLength(2);
	});
	it.each([
		[{ docs: {} }, "docs must be an array"],
		[{ docs: [{ ...page, id: "Bad Id" }] }, "id must match"],
		[{ docs: [page, page] }, "duplicate id start"],
		[{ docs: [{ ...page, body: " " }] }, "body is required"],
		[{ docs: [{ ...page, title: undefined }] }, "title is required"],
		[{ docs: [{ ...page, kind: "Guide!" }] }, "kind must match"],
	])("rejects invalid doc pages: %s", (extra, message) => {
		expect(() => validatePlugin("@example/docs-demo", { package: "@example/docs-demo", root, ...extra })).toThrow(message);
	});
});
