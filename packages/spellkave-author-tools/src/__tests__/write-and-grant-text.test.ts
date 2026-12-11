// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Typed scratch rows and stub ports show what the write, apply, grant and scene tools write, keep and answer."}
// What the contract texts of the write, apply, grant, hand-over, scene and
// finding tools (spellkave_write_rows, _apply_manifest_delta, _diff,
// _grant_role, _list_grants, _prepare_hand_over, _render_scene,
// _stage_scene, _note_doc_gap, _declare_inexpressible) state about rows,
// repeat calls, answers and refusals, checked on the bound tools. Offline:
// in-memory workspace, stub targets and stub grant and scene ports.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import {
	describeManifestSchema,
	inspectManifest,
	renderSchemaManifest,
	ROW_KIND_NATURAL_KEY,
	ROW_KIND_STORAGE_KEY,
} from "@spellkave/world-manifest/tooling";
import { describe, expect, it, vi } from "vitest";
import type { AuthorTarget } from "../author-target";
import { AUTHOR_FINDING_DOC_LIMIT, AUTHOR_FINDING_TEXT_LIMIT, type AuthorFinding, type AuthorToolContext } from "../authoring";
import type { GrantSnapshot } from "../grant-tools";
import type { HandOverPreview } from "../hand-over-tools";
import type { ScenePackage } from "../scene-render";
import { createSpatialFixtureBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

type Details = {
	ok?: boolean;
	rows_added?: number;
	rows_replaced?: number;
	diagnostics?: { code: string; severity: string }[];
	detail?: string;
	[key: string]: unknown;
};
type Rows = Record<string, unknown>[];

const unused = (): never => {
	throw new Error("not used by this test");
};

/** A Node file port that reads the given texts by path. */
const files = (texts: Record<string, string>): NodeToolCapabilities => ({
	node: {
		filesystem: {
			exists: unused,
			isFile: unused,
			readText: (path: string) => {
				const text = texts[path];
				if (text === undefined) throw new Error(`no file ${path}`);
				return text;
			},
			writeText: unused,
			ensureDirectory: unused,
			dirname: unused,
			join: unused,
			resolve: unused,
			moduleDirectory: unused,
		},
		map: {
			writeJpeg: unused,
			mapLayersToBackdrops: unused,
			backdropAssetDataHref: unused,
			attachSpatialGraphImage: unused,
			probeAssetDimensions: unused,
		},
		telemetry: { createRunEmitter: unused },
	},
});

function setup(context: Partial<AuthorToolContext> = {}, capabilities?: NodeToolCapabilities) {
	let toml: string | null = null;
	const workspace: AuthorToolContext["workspace"] = {
		readToml: () => toml,
		writeToml: (next) => {
			toml = next;
			return "<memory>";
		},
	};
	const tools = createSpatialFixtureBoundTools({ workspace, ...context }, invocation(), capabilities);
	const call = async (name: string, args: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(`call-${name}`, args as never)).details as Details;
	const rows = (kind: string) =>
		((toml === null ? {} : (inspectManifest(toml).manifest as Record<string, unknown>))[kind] ?? []) as Rows;
	return { call, rows, toml: () => toml };
}

const scheduler = { id: "w/rr", scheduler_kind: "round_robin", active: true };

describe("spellkave_write_rows", () => {
	it("fills a missing bundle_id from bundle, adds that bundle's header, and names both in the answer", async () => {
		const s = setup();
		const details = await s.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [scheduler] });
		expect(details).toMatchObject({ ok: true, rows_added: 2, bundle: "w", kind: "turn_scheduler", description_per_row_allowed: true });
		expect(s.rows("turn_scheduler")).toMatchObject([{ ...scheduler, bundle_id: "w" }]);
		expect(s.rows("bundles").map((row) => row.bundle_id)).toEqual(["w"]);
	});

	it("keeps a row's own bundle_id and adds no header for kind 'bundles'", async () => {
		const s = setup();
		await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "bundles",
			rows: [{ bundle_id: "base", display_name: "Base", author: "me", version: "1.0.0", depends_on: [] }],
		});
		expect(s.rows("bundles").map((row) => row.bundle_id)).toEqual(["base"]);
		const own = await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "turn_scheduler",
			rows: [{ ...scheduler, bundle_id: "base" }],
		});
		// The header of `bundle` is still added, though no row of this call belongs to it.
		expect(own).toMatchObject({ ok: true, bundles: ["base", "w"] });
		expect(s.rows("turn_scheduler")[0]).toMatchObject({ bundle_id: "base" });
	});

	it("needs bundle even when every row names its own bundle_id", async () => {
		const s = setup();
		await expect(
			s.call("spellkave_write_rows", { kind: "turn_scheduler", rows: [{ ...scheduler, bundle_id: "w" }] }),
		).rejects.toThrow("`bundle` is required");
	});

	it("replaces a scratch row with the same key; only four kinds have no key and append", async () => {
		const s = setup();
		await s.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [scheduler] });
		const again = await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "turn_scheduler",
			rows: [{ ...scheduler, active: false }],
		});
		expect(again).toMatchObject({ ok: true, rows_added: 1, rows_replaced: 1 });
		expect(s.rows("turn_scheduler")).toMatchObject([{ ...scheduler, active: false, bundle_id: "w" }]);

		const schema = describeManifestSchema() as { properties: Record<string, { type?: string }> };
		const keyless = Object.entries(schema.properties)
			.filter(([kind, value]) => kind !== "include" && value.type === "array")
			.map(([kind]) => kind)
			.filter((kind) => !(kind in ROW_KIND_NATURAL_KEY) && !(kind in ROW_KIND_STORAGE_KEY));
		expect(keyless.sort()).toEqual([
			"binding_preconditions",
			"consequence_frame_writes",
			"place_graph_instances",
			"retractions",
		]);
	});

	it("throws for an unknown kind or no rows, naming the valid kinds", async () => {
		const s = setup();
		await expect(s.call("spellkave_write_rows", { bundle: "w", kind: "turn_schedulers", rows: [scheduler] })).rejects.toThrow(
			/unsupported kind 'turn_schedulers'.*turn_scheduler/,
		);
		await expect(s.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [] })).rejects.toThrow(
			"at least one row",
		);
	});

	it("throws for a column the kind does not have", async () => {
		const s = setup();
		await expect(
			s.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [{ ...scheduler, speed: 1 }] }),
		).rejects.toThrow("unknown field `speed`");
		expect(s.toml()).toBeNull();
	});

	it("saves nothing on a fatal finding and answers ok false with diagnostics", async () => {
		const s = setup();
		const details = await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "turn_scheduler",
			rows: [{ ...scheduler, scheduler_kind: "no_such_kind" }],
		});
		expect(details.ok).toBe(false);
		expect(details.diagnostics?.some((d) => d.severity === "fatal")).toBe(true);
		expect(s.toml()).toBeNull();
	});

	it("writes only the given rows: an affordance row gets no niche attachment, only a warning", async () => {
		const s = setup();
		await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "niche_definitions",
			rows: [{ niche_id: "creature", display_name: "Creature", description: "", predicate_source: "", provider: "actor" }],
		});
		const details = await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "affordance_templates",
			rows: [
				{
					template_id: "w/step",
					niche_id: "creature",
					capability_id: "",
					display_name: "Step",
					predicate_bool: true,
					outcome_template_id: "",
					range_m: 0,
					accepts_global_storm: false,
				},
			],
		});
		expect(details).toMatchObject({ ok: true });
		expect(details.attachment_warnings).toHaveLength(1);
		expect(s.rows("spatial_niche_attachments")).toEqual([]);
	});
});

describe("spellkave_set_metadata", () => {
	it("counts the header it adds for a new bundle in rows_added", async () => {
		const s = setup();
		const details = await s.call("spellkave_set_metadata", {
			bundle: "w",
			target: "namespace",
			key: "w.hints",
			value: { audience: "public" },
		});
		expect(details).toMatchObject({ ok: true, rows_added: 2, updates: 1 });
		expect(s.rows("bundles").map((row) => row.bundle_id)).toEqual(["w"]);
	});
});

/** A target whose applyBatch records what it was sent and answers ok. */
function recordingTarget(kind: "live" | "local") {
	const sent: string[] = [];
	const target: AuthorTarget = {
		kind,
		lookup: () => [],
		resolveRef: (rowKind, id) => rowKind === "bundles" && id === "core",
		applyBatch: async (toml) => {
			sent.push(toml);
			return { ok: true };
		},
	};
	return { target, sent };
}

describe("spellkave_apply_manifest_delta", () => {
	it("sends the scratch to the target and leaves the scratch as it was", async () => {
		const { target, sent } = recordingTarget("local");
		const s = setup({ target });
		await s.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [scheduler] });
		const before = s.toml();
		const details = await s.call("spellkave_apply_manifest_delta", {});
		expect(details).toMatchObject({ ok: true, target: "local", source: "scratch" });
		expect(sent).toHaveLength(1);
		expect(sent[0]).toContain("w/rr");
		expect(s.toml()).toBe(before);
		await s.call("spellkave_apply_manifest_delta", {});
		expect(sent).toHaveLength(2);
	});

	it("sends toml instead of the scratch when given", async () => {
		const { target, sent } = recordingTarget("live");
		const s = setup({ target });
		await s.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [scheduler] });
		const other = renderSchemaManifest({ schema_version: "1.0.0" });
		expect(await s.call("spellkave_apply_manifest_delta", { toml: other })).toMatchObject({ ok: true, target: "live", source: "toml" });
		expect(sent).toEqual([other]);
	});

	it("throws with an empty scratch and no toml, and without a target or connection", async () => {
		const { target } = recordingTarget("local");
		await expect(setup({ target }).call("spellkave_apply_manifest_delta", {})).rejects.toThrow("workspace scratch is empty");
		const offline = setup();
		await offline.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [scheduler] });
		await expect(offline.call("spellkave_apply_manifest_delta", {})).rejects.toThrow("not connected");
	});
});

describe("spellkave_diff", () => {
	const left = renderSchemaManifest({ schema_version: "1.0.0" });
	it("refuses a map_key entry without '=', naming the parameter", async () => {
		const s = setup({}, files({ "a.toml": left, "b.toml": left }));
		await expect(s.call("spellkave_diff", { left: "a.toml", right: "b.toml", map_key: ["hero_1"] })).rejects.toThrow(
			/^map_key: expected from=to/,
		);
	});
	it("answers counts and lists for two readable files", async () => {
		const s = setup({}, files({ "a.toml": left, "b.toml": left }));
		expect(await s.call("spellkave_diff", { left: "a.toml", right: "b.toml" })).toMatchObject({
			ok: true,
			kind: "manifest_diff",
			only_left: 0,
			only_right: 0,
			changed: 0,
			unkeyed_kinds: [],
		});
	});
});

const caller = "a".repeat(64);

function grantPort(overrides: Partial<GrantSnapshot> = {}) {
	const snapshot: GrantSnapshot = {
		protocolVersion: 1,
		identity: caller,
		endpoint: "http://local/world",
		worldInstanceId: "epoch-a",
		tick: "90",
		publisher: true,
		completeInventory: true,
		inventory: [
			{ role: "dm", kind: "place_graph", reference: "forest", canBind: true, expansionMember: true, expansionComplete: true },
		],
		bindings: [],
		...overrides,
	};
	const apply = vi.fn(async (_toml: string) => ({ ok: true }));
	return { snapshot, apply, grants: { snapshot: async () => snapshot, apply } };
}

describe("spellkave_grant_role", () => {
	const grant = { role: "dm", subject: "b".repeat(64), extent_kind: "place_graph", extent: "forest" };

	it("without a grant port validates against the scratch workspace alone and throws on a fatal finding", async () => {
		const s = setup();
		await s.call("spellkave_write_rows", { bundle: "w", kind: "turn_scheduler", rows: [scheduler] });
		await expect(s.call("spellkave_grant_role", { ...grant, bundle: "w" })).rejects.toThrow("workspace grant validation failed");
		expect(s.rows("role_bindings")).toEqual([]);
	});

	it("without a grant port writes one scratch row; a repeat call replaces it", async () => {
		const s = setup();
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "role_definitions",
			rows: [{ role_id: "w/warden", display_name: "Warden", description: "", capability_ids: [] }],
		});
		const local = { ...grant, role: "w/warden", extent: "w/g" };
		const first = await s.call("spellkave_grant_role", { ...local, bundle: "w" });
		expect(first).toMatchObject({ ok: true, bundle: "w", scripted: true, authority: "server-decides" });
		await s.call("spellkave_grant_role", { ...local, bundle: "w", description: "again" });
		expect(s.rows("role_bindings")).toHaveLength(1);
		expect(s.rows("role_bindings")[0]).toMatchObject({
			binding_id: (first.binding_ids as string[])[0],
			subject: grant.subject,
			role_id: "w/warden",
			extent_ref: "w/g",
			description: "again",
		});
	});

	it("without a grant port refuses '$sender' and '*'", async () => {
		const s = setup();
		await expect(s.call("spellkave_grant_role", { ...grant, subject: "$sender", bundle: "w" })).rejects.toThrow("concrete subject");
		await expect(s.call("spellkave_grant_role", { ...grant, extent: "*", bundle: "w" })).rejects.toThrow("complete live inventory");
	});

	it("with a grant port sends the binding at once, with '$sender' as the caller, and touches no scratch", async () => {
		const { grants, apply } = grantPort();
		const s = setup({ grants });
		const details = await s.call("spellkave_grant_role", { ...grant, subject: "$sender" });
		expect(details).toMatchObject({ ok: true, preview: ["admitted"] });
		expect(apply).toHaveBeenCalledTimes(1);
		expect(apply.mock.calls[0]![0]).toContain(`subject = "${caller}"`);
		expect(s.toml()).toBeNull();
	});

	it("on a live target without the grant port refuses before writing", async () => {
		const { target, sent } = recordingTarget("live");
		const s = setup({ target });
		await expect(s.call("spellkave_grant_role", { ...grant, bundle: "w" })).rejects.toThrow("grant protocol unsupported");
		expect(sent).toEqual([]);
		expect(s.toml()).toBeNull();
	});
});

describe("spellkave_list_grants", () => {
	it("filters the bindings this connection sees by exact subject, role and extent", async () => {
		const row = (role_id: string, extent_ref: string) => ({
			binding_id: `${role_id}-${extent_ref}`,
			bundle_id: "",
			subject: caller,
			role_id,
			extent_kind_ref: "place_graph",
			extent_ref,
			expires_at_tick: null,
			description: "",
		});
		const { grants } = grantPort({ publisher: false, bindings: [row("dm", "forest"), row("dm", "town"), row("scout", "forest")] });
		const s = setup({ grants });
		expect(await s.call("spellkave_list_grants", { role: "dm", extent: "forest" })).toEqual({
			ok: true,
			bindings: [row("dm", "forest")],
			coverage: "scoped",
		});
	});
});

describe("spellkave_prepare_hand_over", () => {
	it("reads the preview, writes nothing, and refuses the current holder as the new one", async () => {
		const { grants, apply } = grantPort();
		const preview: HandOverPreview = {
			binding: {
				binding_id: "b1",
				bundle_id: "",
				subject: caller,
				role_id: "dm",
				extent_kind_ref: "place_graph",
				extent_ref: "forest",
				expires_at_tick: null,
				description: "",
			},
			expected_digest: "c".repeat(64),
			expected_merged_role_digest: "d".repeat(64),
			expected_incarnation: "inc",
			expected_revision: "4",
			source_tick: "90",
			context: {},
		};
		const s = setup({ grants: { ...grants, prepareHandOver: async () => preview, transferReceipt: async () => undefined } });
		const details = await s.call("spellkave_prepare_hand_over", { binding_id: "b1", subject: `0x${"E".repeat(64)}` });
		expect(details).toMatchObject({
			binding_id: "b1",
			subject: "e".repeat(64),
			expected_revision: "4",
			preview_is_frozen: false,
		});
		expect(apply).not.toHaveBeenCalled();
		await expect(s.call("spellkave_prepare_hand_over", { binding_id: "b1", subject: "$sender" })).rejects.toThrow(
			"already holds",
		);
	});
});

const catalog = renderSchemaManifest({
	schema_version: "1.0.0",
	bundles: [
		{
			bundle_id: "catalog",
			display_name: "Catalog",
			author: "test",
			version: "1.0.0",
			depends_on: ["core"],
			default_extent_shape_id: "core/area/node_ball",
			default_extent_params_json: '{"ball_radius":0}',
		},
	],
	place_graphs: [
		{ bundle_id: "catalog", place_graph_id: "catalog/room", substrate_id: "indoor", display_name: "Room", anchor_node_id: "catalog/room/entry" },
	],
	place_nodes: [
		{
			bundle_id: "catalog",
			node_id: "catalog/room/entry",
			place_graph_id: "catalog/room",
			pos_x: 0,
			pos_y: 0,
			local_id: "entry",
			substrate_id: "indoor",
			display_name: "Entry",
		},
	],
	entity_definitions: [{ bundle_id: "catalog", entity_def_id: "catalog/target", display_name: "Target" }],
});
const scenePackage: ScenePackage = {
	format: "spellkave-scene/v1",
	id: "room",
	version: "1.0.0",
	bundle_id: "trials",
	blueprint_id: "catalog/room",
	dependencies: ["catalog"],
	figures: [
		{ key: "targets", entity_def_id: "catalog/target", node_local_id: "entry", kind: "npc", name: "Target", default_count: 1, max_count: 2 },
	],
};
const sceneArgs = {
	package: scenePackage,
	values: { anchor_id: "catalog/room/entry", counts: { targets: 2 } },
	setup_name: "trial-a",
	dependencies: [catalog],
};

describe("spellkave_render_scene and spellkave_stage_scene", () => {
	it("renders offline into a plan, writes nothing, and names the generated keys", async () => {
		const s = setup();
		const details = await s.call("spellkave_render_scene", sceneArgs);
		const plan = details.plan as { generated: { graph_id: string; entity_keys: string[] }; phases: { name: string }[]; source_review?: unknown };
		expect(plan.generated.graph_id).toBe("trials/trial-a");
		expect(plan.generated.entity_keys).toEqual(["trials/trial-a/figure/targets/1", "trials/trial-a/figure/targets/2"]);
		expect(plan.phases.map((phase) => phase.name)).toEqual(["graph", "population"]);
		expect(plan.source_review).toBeUndefined();
		expect(s.toml()).toBeNull();
	});

	it("refuses an invalid package with the path of the bad field", async () => {
		const s = setup();
		await expect(
			s.call("spellkave_render_scene", { ...sceneArgs, values: { anchor_id: "catalog/room/entry", counts: { targets: 3 } } }),
		).rejects.toThrow("values.counts.targets: exceeds package maximum");
	});

	it("stage_scene throws without a scene port or with an offline plan", async () => {
		const plan = (await setup().call("spellkave_render_scene", sceneArgs)).plan;
		await expect(setup().call("spellkave_stage_scene", { plan, expected_world_instance_id: "epoch" })).rejects.toThrow(
			"supporting caller connection",
		);
		const apply = vi.fn(async () => ({ ok: true }));
		const scenes = { snapshot: unused, apply };
		await expect(
			setup({ scenes }).call("spellkave_stage_scene", { plan, expected_world_instance_id: "epoch" }),
		).rejects.toThrow("offline render is not live admission");
		expect(apply).not.toHaveBeenCalled();
	});
});

describe("spellkave_note_doc_gap and spellkave_declare_inexpressible", () => {
	const gap = { doc: "manifest-format", expected: "x", actual: "y" };

	it("hand the finding to the host port, answer where it was kept, and write nothing", async () => {
		const findings: unknown[] = [];
		const s = setup({ onFinding: (finding) => {
			findings.push(finding);
			return { recorded: true, where: "the host log" };
		} });
		expect(await s.call("spellkave_note_doc_gap", gap)).toEqual({ ...gap, recorded: true, where: "the host log" });
		expect(await s.call("spellkave_declare_inexpressible", { reason: "no row kind" }))
			.toEqual({ reason: "no row kind", recorded: true, where: "the host log" });
		expect(findings).toEqual([{ kind: "doc_gap", ...gap }, { kind: "inexpressible", reason: "no row kind" }]);
		expect(s.toml()).toBeNull();
	});

	it("bound the echoed and handed-over text to the kept limits and flag what was cut", async () => {
		const findings: AuthorFinding[] = [];
		const s = setup({ onFinding: (finding) => { findings.push(finding); return { recorded: true, where: "w" }; } });
		const long = "\u{1F600}".repeat(AUTHOR_FINDING_TEXT_LIMIT + 10);
		const details = await s.call("spellkave_note_doc_gap", { doc: "d".repeat(AUTHOR_FINDING_DOC_LIMIT + 1), expected: long, actual: "a" });
		expect(details).toMatchObject({ actual: "a", truncated_fields: ["doc", "expected"], recorded: true });
		expect(details.doc).toBe("d".repeat(AUTHOR_FINDING_DOC_LIMIT));
		expect(details.expected).toBe("\u{1F600}".repeat(AUTHOR_FINDING_TEXT_LIMIT));
		expect(findings[0]).toEqual({ kind: "doc_gap", doc: details.doc, expected: details.expected, actual: "a", truncated_fields: ["doc", "expected"] });
		expect(await s.call("spellkave_declare_inexpressible", { reason: "short" })).not.toHaveProperty("truncated_fields");
	});

	it("answer not recorded, without throwing, when the port fails, confirms nothing, or is absent", async () => {
		const failing = setup({ onFinding: () => { throw new Error("EACCES /secret/path"); } });
		const failed = await failing.call("spellkave_note_doc_gap", gap);
		expect(failed).toEqual({ ...gap, recorded: false, detail: "The host failed to write its findings log." });
		expect(JSON.stringify(failed)).not.toContain("/secret/path");
		expect(await setup({ onFinding: () => {} }).call("spellkave_declare_inexpressible", { reason: "r" }))
			.toEqual({ reason: "r", recorded: false, detail: "This host did not confirm that it kept the finding." });
		expect(await setup().call("spellkave_declare_inexpressible", { reason: "r" }))
			.toEqual({ reason: "r", recorded: false, detail: "This host keeps no findings log." });
	});
});
