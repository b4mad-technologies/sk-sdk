import { DECIMAL_ID_PATTERN } from "@spellkave/world-model";
import { Type } from "typebox";
import { WRITE_BUNDLE_DEFAULT_TEXT } from "./bundle-text";
import { declareTool } from "./declare-tool";
export const GRANT_ROLE_TOOL = "spellkave_grant_role";
export const REVOKE_ROLE_TOOL = "spellkave_revoke_role";
export const LIST_GRANTS_TOOL = "spellkave_list_grants";
export const EXPORT_GRANTS_TOOL = "spellkave_export_grants";
// What the texts below state is checked offline in
// packages/spellkave-author-tools/src/__tests__/grant-tools.test.ts,
// hand-over-tools.test.ts and write-and-grant-text.test.ts.

/** The tools that need the world's caller grant protocol: what a host without it answers. */
const GRANT_PROTOCOL_TEXT = "Without a live connection offering the caller grant protocol it throws.";
/** A field copied from the spellkave_prepare_hand_over answer. */
const COPIED_PRECONDITION_TEXT = "From the spellkave_prepare_hand_over answer.";
/** The new holder of a binding, as hand-over preparation and commit read it. */
const NEW_HOLDER_TEXT =
	"New holder: a 64-hex identity ('0x' and upper case allowed), an NPC key, or '$sender' for you.";

export const GRANT_ROLE_PARAMS = Type.Object({
	role: Type.String({ description: "Role id, e.g. 'dm'." }),
	subject: Type.String({
		description: "A 64-hex identity, an NPC key, or '$sender' for you (live only).",
	}),
	extent_kind: Type.String({ default: "place_graph", description: "Extent kind, e.g. 'place_graph' or 'bundle'." }),
	extent: Type.String({
		description:
			"Extent id, e.g. 'kavemouth/inn'. Live only: '*' binds every extent of the role's whole-world expansion in your grant inventory, of any kind, and needs that inventory complete and bindable.",
	}),
	expires_at_tick: Type.Optional(
		Type.String({ pattern: DECIMAL_ID_PATTERN, description: "Expiry tick stored on the binding, e.g. '1200'." }),
	),
	description: Type.Optional(Type.String({ description: "Free text stored on the binding." })),
	bundle: Type.Optional(
		Type.String({
			description:
				"Owner of a scratch or local-target binding; a live grant ignores it. " +
				WRITE_BUNDLE_DEFAULT_TEXT,
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_grant_role",
	group: "access",
	label: "Grant role",
	description:
		"Bind `subject` to role `role` over one extent; calling again with the same arguments rewrites the same binding. " +
		"With the caller grant protocol the binding is sent to the connected world at once, as you: it throws before sending when your grant inventory denies it, else answers binding_ids, coverage and preview, ok false carrying the world's refusal. " +
		"Without the protocol it writes the local folder target's files, answering ok false with detail when they do not validate, or else the scratch workspace, validated alone so role and extent must be defined there, throwing on a fatal finding; a live connection without it throws. " +
		"Bind a character's identity with spellkave_bind_actor; spellkave_docs doc=grants covers bind authority and expiry.",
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

export const REVOKE_ROLE_PARAMS = Type.Object({
	binding_id: Type.String({
		description: "Binding id, from spellkave_list_grants or spellkave_grant_role.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_revoke_role",
	group: "access",
	label: "Revoke role",
	description:
		"Remove one role binding from the connected world at once, as you; it throws when the binding is not visible to you or your grant inventory cannot manage it. " +
		"A world refusal comes back as ok false with its detail and code. " +
		"Otherwise it reads the bindings again: ok only when the binding is confirmed gone, else ok false with detail 'revocation not confirmed: …' and the binding may still hold; a changed destination throws. " +
		GRANT_PROTOCOL_TEXT,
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
	subject: Type.Optional(Type.String({ description: "Exact subject to keep." })),
	role: Type.Optional(Type.String({ description: "Exact role id to keep, e.g. 'dm'." })),
	extent: Type.Optional(Type.String({ description: "Exact extent id to keep, any extent kind." })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_list_grants",
	group: "access",
	label: "List grants",
	description:
		"List the role bindings the connected world shows you, read only: ok, bindings (role binding rows) and coverage, 'complete' for a publisher, else 'scoped'. " +
		GRANT_PROTOCOL_TEXT,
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

export const EXPORT_GRANTS_PARAMS = Type.Object({
	out: Type.Optional(
		Type.String({
			description:
				"Also write the artifact as JSON to this file path, overwriting it; a host that cannot write files throws.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_export_grants",
	group: "access",
	label: "Export grants",
	description:
		"Return the role bindings no bundle owns that the connected world shows you, as artifact 'spellkave-grants/v1': a manifest, a receipt with endpoint, world instance, tick, original expiries, coverage and artifact digest, and an envelope digest. " +
		"Coverage is 'complete' for a publisher, else 'scoped' to what you can see. " +
		"It changes no world and throws on a binding without a concrete subject. " +
		GRANT_PROTOCOL_TEXT + " " +
		"No tool restores it; spellkave_docs doc=grants section='Restore after reset' describes the operator's restore.",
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
	binding_id: Type.String({ description: "Binding id, from spellkave_list_grants." }),
	subject: Type.String({ description: NEW_HOLDER_TEXT }),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_prepare_hand_over",
	group: "access",
	label: "Prepare role handover",
	description:
		"Show what handing one role binding to a new holder involves, changing nothing: the binding, the expected_* values spellkave_hand_over_role needs, the normalised subject, and pending requests, scheduled jobs and held blockers with their coverage. " +
		"The values are preconditions, not a frozen snapshot. " +
		"It throws when the binding is not available to you, the subject already holds it, or the connection lacks the caller hand-over protocol. " +
		"spellkave_docs doc=grants section='Hand over one binding' lists what moves.",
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
	binding_id: Type.String({ description: "Binding id, as prepared." }),
	subject: Type.String({ description: NEW_HOLDER_TEXT }),
	expected_digest: Type.String({ pattern: "^[a-f0-9]{64}$", description: COPIED_PRECONDITION_TEXT }),
	expected_merged_role_digest: Type.String({ pattern: "^[a-f0-9]{64}$", description: COPIED_PRECONDITION_TEXT }),
	expected_incarnation: Type.String({ minLength: 1, maxLength: 256, description: COPIED_PRECONDITION_TEXT }),
	expected_revision: Type.String({ pattern: DECIMAL_ID_PATTERN, description: COPIED_PRECONDITION_TEXT }),
	request_id: Type.String({
		format: "uuid",
		description: "A new UUID, reused on every retry of this hand-over.",
	}),
	reason: Type.String({
		minLength: 1,
		maxLength: 1024,
		description: "Why it moves, stored on the receipt.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_hand_over_role",
	group: "access",
	label: "Hand over role",
	description:
		"Give one role binding a new holder in the connected world at once, as you; role, extent and expiry stay. " +
		"Copy the expected_* values from spellkave_prepare_hand_over. " +
		"It succeeds only with the world's transfer receipt (ok, receipt, reconciled), else throws. " +
		"A retry with the same request_id and arguments returns the receipt when the world shows one, else sends again; spellkave_docs doc=grants section='Hand over one binding' says an identical retry gets the same receipt, and other arguments under a receipted request_id throw. " +
		"It throws without a connection offering the caller hand-over protocol.",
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

