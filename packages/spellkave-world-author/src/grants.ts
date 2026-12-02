import { compose_grant_json, grant_delta_json } from "@spellkave/authoring-wasm";
import { composeGrantWith, grantDeltaWith } from "./grants-core";

export type { GrantInput, GrantRow } from "./grants-core";
/**
 * Uses the authoring compiler to build a role binding from the grant request, caller
 * identity, and existing bindings.
 */
export const composeGrant = (
	...args: Parameters<typeof composeGrantWith> extends [unknown, ...infer T] ? T : never
) => composeGrantWith(compose_grant_json, ...args);
/**
 * Renders role-binding additions and optional revocations as manifest TOML, with an
 * optional world instance constraint.
 */
export const grantDelta = (
	...args: Parameters<typeof grantDeltaWith> extends [unknown, ...infer T] ? T : never
) => grantDeltaWith(grant_delta_json, ...args);
