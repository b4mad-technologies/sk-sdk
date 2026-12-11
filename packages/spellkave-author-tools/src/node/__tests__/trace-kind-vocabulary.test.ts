// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Trace declarations outside scratch exercise Inscribe reference admission across fragment and dependency boundaries."}
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, renderManifestInclude, renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, describe, expect, it } from "vitest";
import type { AuthorTarget } from "../../author-target";
import { createAuthorFacingBoundTools } from "../../__tests__/helpers/authoring";
import { createLocalAuthorTarget } from "../authoring/local-target";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
const header = (bundle_id: string, depends_on: string[] = []) => ({
	bundle_id, depends_on, display_name: bundle_id, author: "test", version: "1",
});
const declaration = (bundle_id: string) => ({
	bundle_id, kind_id: `${bundle_id}/mark`, location_kinds: "place_node", description: "A mark.",
});
const inscribe = (kind: string) => ({
	Inscribe: { kind, location_kind: "binding", location_ref: "ActorSpatialRef", payload_json: "{}" },
});

async function write(target: AuthorTarget, kind: string, verb = false) {
	let scratch = renderSchemaManifest({ schema_version: "1.0.0", bundles: [header("adventure", ["rules"])] });
	const before = scratch;
	const tools = createAuthorFacingBoundTools({
		workspace: { readToml: () => scratch, writeToml: next => ((scratch = next), "scratch") }, target,
	}, { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });
	const name = verb ? "spellkave_define_action_verb" : "spellkave_define_consequence";
	const tool = tools.find(t => t.name === name)!;
	const result = await tool.execute("write", {
		bundle: "adventure", id: "mark",
		...(verb ? { niche_id: "creature", consequence: { frame_writes: [inscribe(kind)] } } : { frame_writes: [inscribe(kind)] }),
	} as never);
	return { details: result.details, persisted: inspectManifest(scratch).manifest, unchanged: scratch === before };
}

function local(source: "sibling" | "dependency") {
	const dir = fs.mkdtempSync(join(tmpdir(), "sk-trace-vocabulary-"));
	dirs.push(dir);
	for (const id of ["rules", "adventure"]) fs.mkdirSync(join(dir, id));
	fs.writeFileSync(join(dir, "rules/manifest.toml"), renderSchemaManifest({
		schema_version: "1.0.0", bundles: [header("rules")],
		// Keep the dependency header in validation even before trace borrowing,
		// so missing kinds cannot be deferred as an incomplete closure.
		capability_definitions: [{ bundle_id: "rules", capability_id: "rules/read", actor_kind: "Any", display_name: "Read", description: "" }],
		...(source === "dependency" ? { trace_kind_definitions: [declaration("rules")] } : {}),
	}));
	fs.writeFileSync(join(dir, "adventure/manifest.toml"), renderSchemaManifest({
		schema_version: "1.0.0", bundles: [header("adventure", ["rules"])],
	}) + (source === "sibling" ? '\n[[include]]\npath = "traces.toml"\n' : ""));
	if (source === "sibling") fs.writeFileSync(join(dir, "adventure/traces.toml"), renderManifestInclude(renderSchemaManifest({
		schema_version: "1.0.0", trace_kind_definitions: [declaration("adventure")],
	})));
	return createLocalAuthorTarget(join(dir, "adventure"));
}

describe.each(["sibling", "dependency"] as const)("trace vocabulary from a %s", source => {
	it.each([["consequence", false], ["action verb", true]] as const)("resolves Inscribe through a %s without persisting borrowed rows", async (_, verb) => {
		const answer = await write(local(source), `${source === "sibling" ? "adventure" : "rules"}/mark`, verb);
		expect(answer.details).toMatchObject({ ok: true, diagnostics: [] });
		expect(answer.persisted.trace_kind_definitions ?? []).toEqual([]);
	});
	it.each([["consequence", false], ["action verb", true]] as const)("refuses an undefined kind in a %s and preserves scratch", async (_, verb) => {
		const answer = await write(local(source), "adventure/missing", verb);
		expect(answer.details).toMatchObject({ ok: false, diagnostics: expect.arrayContaining([
			expect.objectContaining({ code: "MF-VAL-417", severity: "fatal" }),
		]) });
		expect(answer.unchanged).toBe(true);
	});
});

it.each([false, true])("borrows live trace vocabulary, missing accessor: %s", async unavailable => {
	const target: AuthorTarget = {
		kind: "live", resolveRef: () => false, applyBatch: async () => ({ ok: true }),
		lookup: kind => {
			if (kind === "bundles") return [header("adventure", ["rules"]), header("rules")];
			if (kind === "trace_kind_definitions") {
				if (unavailable) throw new Error("Target has no live accessor for trace_kind_definitions");
				return [declaration("rules")];
			}
			// An independent vocabulary owner makes the dependency closure complete,
			// so an unknown trace kind is fatal rather than deferred.
			if (kind === "capability_definitions") return [{
				bundle_id: "rules", capability_id: "rules/read", actor_kind: "Any", display_name: "Read", description: "",
			}];
			return [];
		},
	};
	const answer = await write(target, unavailable ? "spatial_environment_state" : "rules/mark");
	expect(answer.details).toMatchObject({ ok: true, diagnostics: [] });
	expect(answer.persisted.trace_kind_definitions ?? []).toEqual([]);
	const missing = await write(target, "adventure/missing");
	expect(missing.details).toMatchObject({ ok: false, diagnostics: expect.arrayContaining([
		expect.objectContaining({ code: "MF-VAL-417", severity: "fatal" }),
	]) });
	expect(missing.unchanged).toBe(true);
});
