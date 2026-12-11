import { DECIMAL_ID_PATTERN } from "@spellkave/world-model";
import { Type } from "typebox";
import { WRITE_BUNDLE_DEFAULT_TEXT } from "./bundle-text";
import { declareTool } from "./declare-tool";
export const GRANT_ROLE_TOOL = "spellkave_grant_role";
export const REVOKE_ROLE_TOOL = "spellkave_revoke_role";
export const LIST_GRANTS_TOOL = "spellkave_list_grants";
export const EXPORT_GRANTS_TOOL = "spellkave_export_grants";
export const GRANT_ROLE_PARAMS = Type.Object({
	role: Type.String(),
	subject: Type.String(),
	extent_kind: Type.String({ default: "place_graph" }),
	extent: Type.String(),
	expires_at_tick: Type.Optional(Type.String({ pattern: DECIMAL_ID_PATTERN })),
	description: Type.Optional(Type.String()),
	bundle: Type.Optional(
		Type.String({
			description:
				"Bundle that owns the role binding row a scratch or local-target grant writes; a live grant ignores it. " +
				WRITE_BUNDLE_DEFAULT_TEXT,
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_grant_role",
	label: "Grant role",
	description: "Delegate a role through a binding-only manifest delta as the caller. Exact covering frontier.bind.<role> OR all nonempty merged role ids admit the request; no apply or prune privilege is required. Whole-world extent * requires complete inventory and never covers later roots or bundles.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	cli: {
		positionals: ["role", "subject", "extent"],
		examples: [{ command: "sk grant", description: "Grant role" }],
	},
	authority: { kind: "role-binding", readSubject: false },
	admission: {
		anyOf: [
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
		],
		ports: ["grants"],
		argumentGates: [
			"Actual role, old/new binding coverage, batch bounds and destination-instance guards are checked by D-6 on the server.",
		],
	},
	parameters: GRANT_ROLE_PARAMS,
});

export const REVOKE_ROLE_PARAMS = Type.Object({ binding_id: Type.String() }, { additionalProperties: false });

declareTool({
	name: "spellkave_revoke_role",
	label: "Revoke role",
	description: "Retract a manageable binding through the same D-6-checked apply lane as the caller. No apply or prune privilege is required.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	cli: {
		positionals: ["binding_id"],
		examples: [{ command: "sk revoke", description: "Revoke role" }],
	},
	authority: { kind: "role-binding", readSubject: false },
	admission: {
		anyOf: [
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
		],
		ports: ["grants"],
		argumentGates: [
			"Actual role, old/new binding coverage, batch bounds and destination-instance guards are checked by D-6 on the server.",
		],
	},
	parameters: REVOKE_ROLE_PARAMS,
});

export const LIST_GRANTS_PARAMS = Type.Object({
	subject: Type.Optional(Type.String()),
	role: Type.Optional(Type.String()),
	extent: Type.Optional(Type.String()),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_list_grants",
	label: "List grants",
	description: "List only subject-owned or D-6-manageable bindings; filters narrow the authorized set.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	cli: {
		positionals: [],
		examples: [{ command: "sk grants list", description: "List grants" }],
	},
	authority: { kind: "role-binding", readSubject: true },
	admission: {
		anyOf: [
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
		],
		ports: ["grants"],
		argumentGates: [
			"Actual role, old/new binding coverage, batch bounds and destination-instance guards are checked by D-6 on the server.",
		],
	},
	parameters: LIST_GRANTS_PARAMS,
});

export const EXPORT_GRANTS_PARAMS = Type.Object({ out: Type.Optional(Type.String()) }, { additionalProperties: false });

declareTool({
	name: "spellkave_export_grants",
	label: "Export grants",
	description: "Return an artifact of authorized world-owned runtime bindings with source world instance, tick, endpoint, original expiry, digest and complete or scoped coverage. Only a complete publisher export is a reset backup. Optional out uses a host filesystem; hosted delivery returns the artifact.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	cli: {
		positionals: [],
		examples: [{ command: "sk grants export", description: "Export grants" }],
	},
	authority: { kind: "role-binding", readSubject: true },
	admission: {
		anyOf: [
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
		],
		ports: ["grants"],
		argumentGates: [
			"Actual role, old/new binding coverage, batch bounds and destination-instance guards are checked by D-6 on the server.",
		],
	},
	parameters: EXPORT_GRANTS_PARAMS,
});

export const PREPARE_HAND_OVER_TOOL = "spellkave_prepare_hand_over";
export const HAND_OVER_ROLE_TOOL = "spellkave_hand_over_role";
export const PREPARE_HAND_OVER_PARAMS = Type.Object({
	binding_id: Type.String(),
	subject: Type.String(),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_prepare_hand_over",
	label: "Prepare role handover",
	description: "Review one live binding and bounded authorized context as the caller. The preview is not a frozen snapshot; copy every returned precondition into the explicit commit. Shared notes are text, never authority.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	authority: { kind: "role-binding", readSubject: true },
	cli: { positionals: ["binding_id", "subject"] },
	admission: {
		anyOf: [
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
		],
		ports: ["grants"],
		argumentGates: [
			"The server checks old/new D-6 coverage for this binding; the commit also checks reviewed digests, incarnation/revision, expiry and the one-row subject-only envelope.",
		],
		limitations: [
			"Discovery is a conservative capability superset and cannot authorize a transfer or reveal an unauthorized briefing.",
		],
	},
	parameters: PREPARE_HAND_OVER_PARAMS,
});

export const HAND_OVER_ROLE_PARAMS = Type.Object({
	binding_id: Type.String(),
	subject: Type.String(),
	expected_digest: Type.String({ pattern: "^[a-f0-9]{64}$" }),
	expected_merged_role_digest: Type.String({ pattern: "^[a-f0-9]{64}$" }),
	expected_incarnation: Type.String({ minLength: 1, maxLength: 256 }),
	expected_revision: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	request_id: Type.String({ format: "uuid" }),
	reason: Type.String({ minLength: 1, maxLength: 1024 }),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_hand_over_role",
	label: "Hand over role",
	description: "Commit one reviewed subject replacement through guarded apply as the caller. Preserve binding, presence, extent and expiry. Personal consent and NPC holds never transfer. Completion requires a server receipt; reuse the same request UUID to reconcile a lost response.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	authority: { kind: "role-binding", readSubject: true },
	cli: { positionals: ["binding_id", "subject"] },
	admission: {
		anyOf: [
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
		],
		ports: ["grants"],
		argumentGates: [
			"The server checks old/new D-6 coverage for this binding; the commit also checks reviewed digests, incarnation/revision, expiry and the one-row subject-only envelope.",
		],
		limitations: [
			"Discovery is a conservative capability superset and cannot authorize a transfer or reveal an unauthorized briefing.",
		],
	},
	parameters: HAND_OVER_ROLE_PARAMS,
});

