// embedded-manifest: {"category": "schema_object_oracle", "rationale": "A root, two dependencies and a scaffolded scratch show the apply strips scaffolds against the closure read in the same call."}
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, describe, expect, it, vi } from "vitest";

// Every stat answers the same identity and times, as a same-size edit within one
// timestamp tick does; only the bytes tell the files apart.
vi.mock("node:fs", async (original) => {
	const actual = await original<typeof import("node:fs")>();
	return {
		...actual,
		statSync: (...args: Parameters<typeof actual.statSync>) => {
			const stat = actual.statSync(...args);
			return stat === undefined ? stat : Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { ino: 1, mtimeMs: 1, ctimeMs: 1 });
		},
	};
});

const { createAuthorFacingBoundTools } = await import("../../__tests__/helpers/authoring.ts");
const { createLocalAuthorTarget } = await import("../authoring/local-target.ts");

const header = (bundle_id: string, depends_on: string[], extra: Record<string, unknown> = {}) => ({
	bundle_id,
	display_name: bundle_id,
	author: "test",
	version: "1",
	depends_on,
	...extra,
});

let dir = "";
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("a scratch apply to a local target", () => {
	// keep(K2): stamps cannot tell this edit apart; the apply reads the closure afresh.
	it("strips a scaffold for a dependency the root switched to under an identical stamp", async () => {
		dir = fs.mkdtempSync(join(tmpdir(), "sk-fresh-closure-"));
		for (const id of ["dep1", "dep2"]) {
			fs.mkdirSync(join(dir, id));
			fs.writeFileSync(join(dir, id, "manifest.toml"), renderSchemaManifest({ schema_version: "1.0.0", bundles: [header(id, [])] }));
		}
		fs.mkdirSync(join(dir, "w"));
		const rootPath = join(dir, "w", "manifest.toml");
		const root = (dep: string) => renderSchemaManifest({ schema_version: "1.0.0", bundles: [header("w", [dep])] });
		fs.writeFileSync(rootPath, root("dep1"));
		const target = createLocalAuthorTarget(join(dir, "w"));
		expect(target.resolveRef("bundles", "dep2")).toBe(false);
		expect(root("dep2")).toHaveLength(root("dep1").length);
		fs.writeFileSync(rootPath, root("dep2"));

		let scratch: string | null = renderSchemaManifest({
			schema_version: "1.0.0",
			bundles: [header("dep2", ["core"], { description: "Bundle scaffolded by the verb-authoring tools on first write to 'dep2'." })],
		});
		const tools = createAuthorFacingBoundTools(
			{ workspace: { readToml: () => scratch, writeToml: (next) => ((scratch = next), "scratch") }, target },
			{ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal },
		);
		const apply = tools.find((tool) => tool.name === "spellkave_apply_manifest_delta");
		if (!apply) throw new Error("apply tool missing");
		const answer = (await apply.execute("apply", {} as never)).details as { ok?: boolean; detail?: string };
		expect(answer.ok, answer.detail).toBe(true);
		expect(fs.readFileSync(rootPath, "utf8")).not.toContain("scaffolded");
	});
});
