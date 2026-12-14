// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Separate authored and dependency rows prove diagnostic provenance at the shared strict-write boundary."}
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import { createLocalAuthorTarget } from "../node/authoring/local-target";
import { validateScratchAgainstTarget } from "../authoring-verbs";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const header = (bundle_id: string, depends_on: string[] = []) => ({
	bundle_id, depends_on, display_name: bundle_id, author: "test", version: "1",
});
const capability = (capability_id: string, bundle_id: string) => ({
	capability_id, bundle_id, display_name: capability_id, description: "", actor_kind: "Any",
});

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function setup(kind: AuthorTarget["kind"], authoredId = "adventure/read") {
	const rows: Record<string, Record<string, unknown>[]> = {
		bundles: [header("rules"), header("adventure", ["rules"])],
		capability_definitions: [capability("foreign/read", "rules")],
	};
	let target: AuthorTarget = {
		kind, lookup: kind => rows[kind] ?? [], resolveRef: () => true,
		applyBatch: async () => { throw new Error("validation must not apply"); },
	};
	if (kind === "local") {
		const root = mkdtempSync(join(tmpdir(), "sk-borrowed-diagnostics-"));
		roots.push(root);
		for (const bundle of rows.bundles!) {
			const dir = join(root, String(bundle.bundle_id));
			mkdirSync(dir);
			writeFileSync(join(dir, "manifest.toml"), renderSchemaManifest({
				schema_version: "1.0.0", bundles: [bundle],
				...(bundle.bundle_id === "rules" ? { capability_definitions: rows.capability_definitions } : {}),
			}));
		}
		target = createLocalAuthorTarget(join(root, "adventure"));
	}
	const manifest = {
		schema_version: "1.0.0", bundles: [header("adventure", ["rules"])],
		capability_definitions: [capability(authoredId, "adventure")],
		condition_definitions: [{
			bundle_id: "adventure", condition_definition_id: "adventure/reader", display_name: "Reader",
			gate_predicate_source: "", remove_time_policy: "core/remove_policy/independent_lifetime",
			stacking_rule: "core/stacking/single", modifier_template_id: "",
			grants_capability_while_active: ["foreign/read"],
		}],
	};
	let scratch = renderSchemaManifest(manifest);
	const before = scratch;
	const tools = createAuthorFacingBoundTools({
		workspace: { readToml: () => scratch, writeToml: next => ((scratch = next), "scratch") }, target,
	}, { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });
	const write = async (tags?: string[]) => {
		const tool = tools.find(t => t.name === "spellkave_define_resource")!;
		return (await tool.execute("write", { bundle: "adventure", id: "hp", min_value: 0, max_value: 1, tags } as never)).details;
	};
	return { target, manifest, write, before, scratch: () => scratch };
}

describe.each(["local", "live"] as const)("borrowed warnings with a %s target", kind => {
	it("reports a borrowed namespace warning as info and lets a strict verb write", async () => {
		const s = setup(kind);
		expect(await s.write()).toMatchObject({ ok: true, diagnostics: [expect.objectContaining({ code: "MF-VAL-291", severity: "info" })] });
		expect(inspectManifest(s.scratch()).manifest).toMatchObject({ resource_definitions: [expect.objectContaining({ resource_definition_id: "adventure/hp" })] });
		expect(s.scratch()).not.toContain('capability_id = "foreign/read"');
	});

	it("keeps an authored warning blocking even in the same kind as a borrowed warning", async () => {
		const s = setup(kind, "foreign/authored");
		expect(await s.write()).toMatchObject({ ok: false, diagnostics: expect.arrayContaining([
			expect.objectContaining({ code: "MF-VAL-291", severity: "info" }),
			expect.objectContaining({ code: "MF-VAL-291", severity: "warning" }),
		]) });
		expect(s.scratch()).toBe(s.before);
	});

	it("keeps a warning on the newly written row blocking", async () => {
		const s = setup(kind);
		expect(await s.write(["flat"])).toMatchObject({ ok: false, diagnostics: expect.arrayContaining([
			expect.objectContaining({ code: "MF-VAL-297", severity: "warning" }),
		]) });
		expect(s.scratch()).toBe(s.before);
	});

	it("keeps fatal diagnostics on borrowed catalogs at their admission severity", () => {
		const s = setup(kind);
		const diagnostics = validateScratchAgainstTarget({
			...s.manifest,
			role_bindings: [{ binding_id: "adventure/reader", bundle_id: "adventure", role_id: "rules/reader", subject: "$sender", extent_kind_ref: "bundle", extent_ref: "adventure", description: "" }],
		}, {
			...s.target,
			lookup: table => table === "role_definitions"
				? [{ role_id: "rules/reader", bundle_id: "rules", display_name: "Reader", description: "", capability_ids: ["rules/missing"] }]
				: s.target.lookup(table),
			readSnapshot: undefined,
		});
		expect(diagnostics).toEqual(expect.arrayContaining([
			expect.objectContaining({ severity: "fatal", message: expect.stringContaining("rules/missing") }),
		]));
	});

	it("keeps an authored reference to a missing borrowed capability fatal", () => {
		const s = setup(kind);
		s.manifest.condition_definitions[0]!.grants_capability_while_active = ["rules/missing"];
		expect(validateScratchAgainstTarget(s.manifest, s.target)).toEqual(expect.arrayContaining([
			expect.objectContaining({ code: "MF-VAL-316", severity: "fatal" }),
		]));
	});
});
