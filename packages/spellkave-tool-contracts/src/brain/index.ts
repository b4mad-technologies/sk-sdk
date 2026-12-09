import { isHostCode, type HostCode } from "@spellkave/world-model";
import { Compile } from "typebox/schema";
import schema from "../../contracts/brain-v2.schema.json" with { type: "json" };
import type * as Wire from "./schema-types.ts";

/** A decision uses canonical decimal IDs and a stable, author-chosen rule name.
 * Copy offered references from the observation. Optional note fields are local
 * log metadata. Dispatch text must fit 1024 UTF-8 bytes. */
export type Decision = Wire.Decision;

/** SDK local diagnostics use the existing world-model HostCode vocabulary.
 * See the host_code exception in scripts/contract-drift-exceptions.json. */
export type Last = Omit<Wire.Last, "host_code"> & { readonly host_code?: HostCode | null };

/** One player seat snapshot. Null means unavailable; last is absent or null
 * before the first result. IDs are decimal strings; integer states are exact
 * JSON numbers. The runtime refuses states outside the JS safe integer range. */
export type Observation = Omit<Wire.Observation, "last"> & { readonly last?: Last | null };

// TypeBox 1.1 evaluates array keywords on null in a nullable array type.
const definitions = JSON.parse(JSON.stringify(schema.$defs, (_key, value: unknown) => {
	if (typeof value !== "object" || value === null || !("type" in value) ||
		!Array.isArray(value.type) || !value.type.includes("array")) return value;
	const { type, ...keywords } = value;
	return { anyOf: type.map((kind) => kind === "array" ? { ...keywords, type: kind } : { type: kind }) };
}));
// Keep the pinned schema intact. The SDK's local diagnostic set is deliberately
// distinct; isHostCode below narrows this runtime-only validation overlay.
definitions.HostCode = { type: "string" };
const observationCheck = Compile({ $defs: definitions, $ref: "#/$defs/Observation" });
const decisionCheck = Compile({ $defs: definitions, $ref: "#/$defs/Decision" });

/** Validate the SDK observation view, including its local diagnostic vocabulary. */
export function isObservation(value: unknown): value is Observation {
	if (!observationCheck.Check(value)) return false;
	const observation = value as Observation;
	return Number.isSafeInteger(observation.tick) && Number.isSafeInteger(observation.step) &&
		Object.values(observation.self.states).every((state) => typeof state !== "number" || Number.isSafeInteger(state)) &&
		observation.traces.every((trace) => Number.isSafeInteger(trace.inscribed_at)) &&
		(observation.last?.host_code == null || isHostCode(observation.last.host_code));
}

/** Validate before dispatch. The pinned string limit is also enforced in UTF-8 bytes. */
export function isDecision(value: unknown): value is Decision {
	if (!decisionCheck.Check(value)) return false;
	const decision = value as Decision;
	return !("dispatch_text" in decision) || decision.dispatch_text == null ||
		utf8Length(decision.dispatch_text) <= 1024;
}

// Iterate Unicode code points; unpaired UTF-16 surrogates encode as the
// three-byte replacement character, just as a UTF-8 encoder would do.
function utf8Length(text: string): number {
	let bytes = 0;
	for (const character of text) {
		const code = character.codePointAt(0)!;
		bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
	}
	return bytes;
}
