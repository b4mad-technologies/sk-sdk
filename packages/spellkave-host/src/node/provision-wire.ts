/** Canonical private rehearsal protocol. Ops vendors this file verbatim. */
import { Type, type Static } from "typebox";

export const listenerSocket = "/var/run/spellkave-test/client/listener.sock";
export const provisionPath = "/platform/worlds";
export const requestLimit = 1024;
const strict = { additionalProperties: false };
export const requestId = Type.String({ pattern: "^[a-f0-9]{32}$", maxLength: 32 });
export const provisionRequest = Type.Object({ target: Type.Literal("test"), requestId }, strict);
export type ProvisionRequest = Static<typeof provisionRequest>;
export const provisionReceipt = Type.Object({
	...provisionRequest.properties,
	database: Type.String({ pattern: "^dev-w[a-f0-9]{14}-1$", maxLength: 21 }),
	identity: Type.String({ pattern: "^[a-f0-9]{64}$", maxLength: 64 }),
	url: Type.Literal("http://127.0.0.1:3000"),
}, strict);
export type ProvisionReceipt = Static<typeof provisionReceipt>;
export const refusals = ["disabled", "developer_required", "quota", "retired", "busy", "unavailable"] as const;
export type Refusal = typeof refusals[number];
export const provisionResponse = Type.Union([
	provisionReceipt, Type.Object({ error: Type.Union(refusals.map(code => Type.Literal(code))) }, strict),
]);
export type ProvisionResponse = ProvisionReceipt | { error: Refusal };
