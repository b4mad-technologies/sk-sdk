import { TOOL_ROLES, type ToolRole } from "./contract-data";

/**
 * Replaces the retired sk-jay0.5.1.21.2 pre-cut parity freeze (bead closed;
 * migration done). That test pinned every contract byte against a one-time
 * historical snapshot forever, so any intentional improvement failed CI.
 *
 * This module implements the two checks a live package needs instead:
 *
 *  - Rolling VISIBLE-DRIFT snapshots (`tool-contracts.snapshot/`): every
 *    change to a contract — new tool, new optional parameter, description
 *    text — must show up as a diff against the corresponding tool file, forcing a deliberate
 *    `pnpm --filter @spellkave/tool-contracts run capture-contracts` re-run.
 *  - A HARD compatibility gate that walks the diff between the previously
 *    *committed* snapshot (read from git, not the working tree — see
 *    `readCommittedSnapshot` in the Git baseline reader) and
 *    the live contracts, and refuses anything that could break a shipped
 *    client unless a matching entry exists in the acknowledgement sidecar.
 */

export const CONTRACT_SNAPSHOT_FORMAT = "spellkave-tool-contracts/contract-snapshot/v1";

/** Serialised parameter shape: a plain JSON-Schema object (TypeBox IS JSON Schema). */
export type SerialisedSchema = Record<string, unknown>;

/**
 * Snapshot-friendly tool descriptor with a plain parameter schema and optional admission,
 * authority, prompt and CLI metadata.
 */
export interface SerialisedContract {
	admission?: object;
	authority?: object;
	name: string;
	label: string;
	description: string;
	parameters: SerialisedSchema;
	executionMode: string;
	promptSnippet?: string;
	promptGuidelines?: readonly string[];
	cli?: Record<string, unknown>;
	examples?: readonly { args: Record<string, unknown>; description: string }[];
	group?: string;
	roles: readonly ToolRole[];
}

/**
 * Contract snapshot containing serialized descriptors and ordered rosters for each canonical
 * role.
 */
export interface ContractSnapshotFile {
	format: typeof CONTRACT_SNAPSHOT_FORMAT;
	tools: readonly SerialisedContract[];
	rosters: Readonly<Record<ToolRole, readonly string[]>>;
}

/** Known top-level fields: anything else on a contract is untyped drift the JSON cast can't catch. */
const KNOWN_CONTRACT_KEYS = new Set([
	"name",
	"label",
	"description",
	"parameters",
	"executionMode",
	"promptSnippet",
	"promptGuidelines",
	"cli",
	"examples",
	"group",
	"roles",
	"authority",
	"admission",
]);

/**
 * Returns enumerable own fields outside the known descriptor keys, exposing untyped drift
 * without discarding it.
 */
export function unknownContractFields(contract: object): string[] {
	return Object.keys(contract).filter((key) => !KNOWN_CONTRACT_KEYS.has(key));
}

/** Deterministic key order so the committed snapshot diffs cleanly, field by field. */
export function serialiseContract(contract: {
	name: string;
	label: string;
	description: string;
	parameters: object;
	executionMode: string;
	promptSnippet?: string;
	promptGuidelines?: readonly string[];
	cli?: object;
	examples?: readonly { args: object; description: string }[];
	group?: string;
	authority?: object;
	admission?: object;
	roles: readonly ToolRole[];
}): SerialisedContract {
	return {
		name: contract.name,
		label: contract.label,
		description: contract.description,
		parameters: JSON.parse(JSON.stringify(contract.parameters)) as SerialisedSchema,
		executionMode: contract.executionMode,
		...(contract.promptSnippet === undefined ? {} : { promptSnippet: contract.promptSnippet }),
		...(contract.promptGuidelines === undefined
			? {}
			: { promptGuidelines: [...contract.promptGuidelines] }),
		...(contract.cli === undefined
			? {}
			: { cli: JSON.parse(JSON.stringify(contract.cli)) as Record<string, unknown> }),
		...(contract.examples === undefined
			? {}
			: { examples: JSON.parse(JSON.stringify(contract.examples)) as NonNullable<SerialisedContract["examples"]> }),
		...(contract.group === undefined ? {} : { group: contract.group }),
		roles: [...contract.roles],
		...(contract.authority === undefined ? {} : { authority: contract.authority }),
		...(contract.admission === undefined ? {} : { admission: contract.admission }),
	};
}

/**
 * Serializes descriptors and copies role rosters into the contract snapshot envelope.
 */
export function captureSnapshot(
	contracts: readonly {
		name: string;
		label: string;
		description: string;
		parameters: object;
		executionMode: string;
		promptSnippet?: string;
		promptGuidelines?: readonly string[];
		cli?: object;
		examples?: readonly { args: object; description: string }[];
		roles: readonly ToolRole[];
	}[],
	rosters: Readonly<Record<ToolRole, readonly string[]>>,
): ContractSnapshotFile {
	return {
		format: CONTRACT_SNAPSHOT_FORMAT,
		tools: contracts.map(serialiseContract),
		rosters: {
			PLAYER: [...rosters.PLAYER],
			DM: [...rosters.DM],
			AUTHOR: [...rosters.AUTHOR],
		},
	};
}

/**
 * One compatibility finding with its tool, field path, explanation and before/after values.
 */
export interface BreakingChange {
	tool: string;
	field: string;
	description: string;
	from: unknown;
	to: unknown;
}

const TIGHTENABLE_CONSTRAINT_KEYS = [
	"pattern",
	"format",
	"minimum",
	"maximum",
	"exclusiveMinimum",
	"exclusiveMaximum",
	"minLength",
	"maxLength",
	"minItems",
	"maxItems",
	"multipleOf",
	"uniqueItems",
	"additionalProperties",
] as const;

/** Keywords whose values are instance data, not subschemas: their content is compared verbatim. */
const DATA_KEYWORDS = new Set(["const", "enum", "default", "examples"]);

/**
 * Copies a JSON Schema value without its `description` annotations: every `description` key
 * whose value is a string, at any depth, except inside instance data (`const`, `enum`,
 * `default`, `examples`). A property NAMED `description` survives because its value is a
 * schema object, not a string. Description text is governed by the tool-text gate, not by the
 * compatibility gate, so it never decides whether a change is breaking or acknowledged.
 */
export function withoutDescriptions(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(withoutDescriptions);
	if (value === null || typeof value !== "object") return value;
	const copy: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(value)) {
		if (key === "description" && typeof child === "string") continue;
		copy[key] = DATA_KEYWORDS.has(key) ? child : withoutDescriptions(child);
	}
	return copy;
}

/** Equality of two schema values, ignoring description annotations and key order. */
function primitiveEqual(a: unknown, b: unknown): boolean {
	if (a === undefined || b === undefined) return a === b;
	return canonicalJson(withoutDescriptions(a)) === canonicalJson(withoutDescriptions(b));
}

/** Enum-like value set: a plain `enum`, or a root/`anyOf` union of simple `{type, const}` literals. */
function constValues(node: Record<string, unknown>): unknown[] | null {
	if (Array.isArray(node.enum)) return node.enum;
	const anyOf = withoutDescriptions(node.anyOf);
	if (
		Array.isArray(anyOf) &&
		anyOf.every(
			(branch) =>
				branch !== null &&
				typeof branch === "object" &&
				"const" in (branch as Record<string, unknown>) &&
				Object.keys(branch as Record<string, unknown>).every(
					(key) => key === "type" || key === "const",
				),
		)
	) {
		return anyOf.map((branch) => (branch as { const: unknown }).const);
	}
	return null;
}

/**
 * Appends compatibility findings for supported schema constraints to the supplied changes
 * array. This targeted comparison is not a general JSON Schema equivalence proof.
 */
export function compareSchemaNode(
	tool: string,
	path: string,
	previous: Record<string, unknown>,
	current: Record<string, unknown>,
	changes: BreakingChange[],
): void {
	if (previous.type !== current.type) {
		changes.push({
			tool,
			field: `${path}.type`,
			description: "parameter type changed",
			from: previous.type,
			to: current.type,
		});
	}

	const previousConsts = constValues(previous);
	const currentConsts = constValues(current);
	if (previousConsts !== null) {
		const currentSet = new Set(currentConsts ?? []);
		for (const value of previousConsts) {
			if (!currentSet.has(value)) {
				changes.push({
					tool,
					field: `${path}.enum`,
					description: "enum/union value removed",
					from: value,
					to: undefined,
				});
			}
		}
	} else if (
		(previous.anyOf !== undefined || current.anyOf !== undefined) &&
		!primitiveEqual(previous.anyOf, current.anyOf)
	) {
		changes.push({
			tool,
			field: `${path}.anyOf`,
			description: "union shape changed",
			from: previous.anyOf,
			to: current.anyOf,
		});
	}

	for (const key of TIGHTENABLE_CONSTRAINT_KEYS) {
		if (!primitiveEqual(previous[key], current[key])) {
			changes.push({
				tool,
				field: `${path}.${key}`,
				description: "constraint changed",
				from: previous[key],
				to: current[key],
			});
		}
	}

	if (previous.type === "object") {
		const previousRequired = new Set((previous.required as string[] | undefined) ?? []);
		const currentRequired = new Set((current.required as string[] | undefined) ?? []);
		for (const key of currentRequired) {
			if (!previousRequired.has(key)) {
				changes.push({
					tool,
					field: `${path}.required.${key}`,
					description: "parameter newly required",
					from: false,
					to: true,
				});
			}
		}

		const previousProps = (previous.properties as Record<string, unknown> | undefined) ?? {};
		const currentProps = (current.properties as Record<string, unknown> | undefined) ?? {};
		for (const key of Object.keys(previousProps)) {
			const propPath = `${path}.properties.${key}`;
			if (!(key in currentProps)) {
				changes.push({
					tool,
					field: propPath,
					description: "parameter removed",
					from: previousProps[key],
					to: undefined,
				});
				continue;
			}
			compareSchemaNode(
				tool,
				propPath,
				previousProps[key] as Record<string, unknown>,
				currentProps[key] as Record<string, unknown>,
				changes,
			);
		}
	}

	if (previous.type === "array" && current.type === "array" && previous.items && current.items) {
		compareSchemaNode(
			tool,
			`${path}.items`,
			previous.items as Record<string, unknown>,
			current.items as Record<string, unknown>,
			changes,
		);
	}
}

/**
 * `previous === null` means no committed baseline exists yet (first capture):
 * nothing to break, so it always reports clean.
 */
export function computeBreakingChanges(
	previous: ContractSnapshotFile | null,
	current: ContractSnapshotFile,
): BreakingChange[] {
	if (previous === null) return [];
	const changes: BreakingChange[] = [];
	const previousByName = new Map(previous.tools.map((tool) => [tool.name, tool]));
	const currentByName = new Map(current.tools.map((tool) => [tool.name, tool]));

	for (const [name, previousTool] of previousByName) {
		const currentTool = currentByName.get(name);
		if (currentTool === undefined) {
			changes.push({
				tool: name,
				field: "<tool>",
				description: "tool removed or renamed",
				from: name,
				to: undefined,
			});
			continue;
		}
		if (previousTool.executionMode !== currentTool.executionMode) {
			changes.push({
				tool: name,
				field: "executionMode",
				description: "executionMode changed",
				from: previousTool.executionMode,
				to: currentTool.executionMode,
			});
		}
		compareSchemaNode(
			name,
			"parameters",
			previousTool.parameters as Record<string, unknown>,
			currentTool.parameters as Record<string, unknown>,
			changes,
		);
	}

	for (const role of TOOL_ROLES) {
		const currentSet = new Set(current.rosters[role]);
		for (const name of previous.rosters[role]) {
			if (!currentSet.has(name)) {
				changes.push({
					tool: name,
					field: `roles.${role}`,
					description: `dropped from the ${role} roster`,
					from: role,
					to: undefined,
				});
			}
		}
	}

	return changes;
}

/**
 * Serialized values at most this many UTF-8 bytes long are stored inline in an
 * acknowledgement; longer ones are stored as a SHA-256 digest of the same serialization.
 */
export const ACKNOWLEDGEMENT_INLINE_BYTES = 256;

/**
 * Stand-in for a large acknowledged value: the SHA-256 of its canonical serialization
 * (descriptions removed, keys sorted) plus a human hint. `variants` labels the members when the
 * value is a union (`anyOf`) or other array of schemas.
 */
export interface AcknowledgedDigest {
	sha256: string;
	summary: string;
	variants?: string[];
}

/**
 * Reasoned acknowledgement of one exact breaking change: tool, field, and the before/after
 * values. Each side is either the value itself (`from`/`to`, absent for "no value") or, when
 * its serialization exceeds {@link ACKNOWLEDGEMENT_INLINE_BYTES}, a digest
 * (`fromDigest`/`toDigest`). Matching is exact in both forms, except that `description` text
 * inside schema values is not part of a change (see {@link withoutDescriptions}).
 */
export interface BreakingChangeAcknowledgement {
	tool: string;
	field: string;
	from?: unknown;
	fromDigest?: AcknowledgedDigest;
	to?: unknown;
	toDigest?: AcknowledgedDigest;
	reason: string;
	acknowledgedAt: string;
}

/**
 * Format discriminator used by the breaking-change acknowledgement sidecar.
 */
export const ACKNOWLEDGEMENTS_FORMAT =
	"spellkave-tool-contracts/breaking-change-acknowledgements/v2";

/** Earlier sidecar format with every value inline; still readable, e.g. at an old merge base. */
export const LEGACY_ACKNOWLEDGEMENTS_FORMAT =
	"spellkave-tool-contracts/breaking-change-acknowledgements/v1";

/**
 * Acknowledgement sidecar envelope containing exact before/after change entries.
 */
export interface AcknowledgementsFile {
	format: typeof ACKNOWLEDGEMENTS_FORMAT | typeof LEGACY_ACKNOWLEDGEMENTS_FORMAT;
	entries: readonly BreakingChangeAcknowledgement[];
}

/** JSON with object keys sorted at every depth; `undefined` (no value) serializes as `null`. */
export function canonicalJson(value: unknown): string {
	if (value === undefined || value === null) return "null";
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (typeof value === "object") {
		const fields = Object.entries(value)
			.filter(([, child]) => child !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
			.map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`);
		return `{${fields.join(",")}}`;
	}
	return JSON.stringify(value);
}

/** The part of a change value that is compared: enum members verbatim, schemas without descriptions. */
function comparedValue(field: string, value: unknown): unknown {
	return field.endsWith(".enum") ? value : withoutDescriptions(value);
}

/** Short label of one union member: its constant, its first constant property, or its type. */
export function variantLabel(variant: unknown): string {
	if (variant === null || typeof variant !== "object" || Array.isArray(variant)) {
		return JSON.stringify(variant);
	}
	const node = variant as Record<string, unknown>;
	if (node.const !== undefined) return JSON.stringify(node.const);
	const properties = (node.properties ?? {}) as Record<string, { const?: unknown }>;
	const tag = Object.entries(properties).find(([, field]) => field?.const !== undefined);
	if (tag) return `${tag[0]}: ${JSON.stringify(tag[1].const)}`;
	return typeof node.type === "string" ? node.type : "schema";
}

function summarise(value: unknown, bytes: number): string {
	if (Array.isArray(value)) return `${value.length}-item array, ${bytes} bytes`;
	if (value !== null && typeof value === "object") {
		const type = (value as Record<string, unknown>).type;
		return `${typeof type === "string" ? `${type} schema` : "object"}, ${bytes} bytes`;
	}
	return `${typeof value}, ${bytes} bytes`;
}

/**
 * The stored form of one side of a change: `{ value }` when short (descriptions removed), else
 * `{ digest }`.
 */
export function acknowledgedValue(
	field: string,
	value: unknown,
): { value: unknown } | { digest: AcknowledgedDigest } {
	const compared = comparedValue(field, value);
	const json = canonicalJson(compared);
	const bytes = new TextEncoder().encode(json).length;
	if (bytes <= ACKNOWLEDGEMENT_INLINE_BYTES) return { value: compared };
	const digest: AcknowledgedDigest = { sha256: sha256Hex(json), summary: summarise(compared, bytes) };
	if (Array.isArray(compared) && compared.every((item) => item !== null && typeof item === "object")) {
		digest.variants = compared.map(variantLabel);
	}
	return { digest };
}

function sideKey(field: string, value: unknown, digest: AcknowledgedDigest | undefined): string {
	if (digest !== undefined) return `sha256:${digest.sha256}`;
	const stored = acknowledgedValue(field, value);
	return "digest" in stored ? `sha256:${stored.digest.sha256}` : canonicalJson(stored.value);
}

/**
 * Identity of a change or acknowledgement: tool, field, and both sides in their compared form.
 * Inline and digest forms of the same value produce the same key.
 */
export function acknowledgementKey(entry: {
	tool: string;
	field: string;
	from?: unknown;
	to?: unknown;
	fromDigest?: AcknowledgedDigest;
	toDigest?: AcknowledgedDigest;
}): string {
	return JSON.stringify([
		entry.tool,
		entry.field,
		sideKey(entry.field, entry.from, entry.fromDigest),
		sideKey(entry.field, entry.to, entry.toDigest),
	]);
}

/**
 * Builds the compact stored acknowledgement for a change (or re-encodes an existing entry):
 * short values inline without descriptions, long values as digests.
 */
export function acknowledgementEntry(
	change: Pick<BreakingChangeAcknowledgement, "tool" | "field" | "from" | "to" | "fromDigest" | "toDigest">,
	reason: string,
	acknowledgedAt: string,
): BreakingChangeAcknowledgement {
	const side = (name: "from" | "to", value: unknown, digest: AcknowledgedDigest | undefined) => {
		if (digest !== undefined) return { [`${name}Digest`]: digest };
		if (value === undefined || value === null) return {};
		const stored = acknowledgedValue(change.field, value);
		return "digest" in stored ? { [`${name}Digest`]: stored.digest } : { [name]: stored.value };
	};
	return {
		tool: change.tool,
		field: change.field,
		...side("from", change.from, change.fromDigest),
		...side("to", change.to, change.toDigest),
		reason,
		acknowledgedAt,
	};
}

/** Every breaking change without a matching (tool, field, from, to) acknowledgement entry. */
export function unacknowledgedBreakingChanges(
	changes: readonly BreakingChange[],
	acknowledgements: AcknowledgementsFile,
): BreakingChange[] {
	const acknowledged = new Set(acknowledgements.entries.map(acknowledgementKey));
	return changes.filter((change) => !acknowledged.has(acknowledgementKey(change)));
}

/** Acknowledgement entries that match none of the given breaking changes. */
export function unmatchedAcknowledgements(
	changes: readonly BreakingChange[],
	acknowledgements: AcknowledgementsFile,
): BreakingChangeAcknowledgement[] {
	const current = new Set(changes.map(acknowledgementKey));
	return acknowledgements.entries.filter((entry) => !current.has(acknowledgementKey(entry)));
}

/**
 * Entries this change set adds (absent from `base`, the sidecar at the merge base) that match
 * none of the breaking changes against that merge base: acknowledgements of nothing. Entries
 * already present at the merge base are history from merged changes and never count, so a merge
 * does not oblige the next change to edit the sidecar.
 */
export function staleAcknowledgements(
	changes: readonly BreakingChange[],
	acknowledgements: AcknowledgementsFile,
	base: AcknowledgementsFile,
): BreakingChangeAcknowledgement[] {
	const merged = new Set(base.entries.map(acknowledgementKey));
	return unmatchedAcknowledgements(changes, acknowledgements).filter(
		(entry) => !merged.has(acknowledgementKey(entry)),
	);
}

function formatValue(field: string, value: unknown): string {
	if (value === undefined) return "absent";
	const stored = acknowledgedValue(field, value);
	return "digest" in stored ? `<${stored.digest.summary}>` : JSON.stringify(value);
}

/**
 * Formats a compatibility finding as one diagnostic line with tool, field and before/after
 * values; values too long to store inline are shown as a type and size hint.
 */
export function formatBreakingChange(change: BreakingChange): string {
	return `${change.tool}: ${change.field} — ${change.description} (was ${formatValue(change.field, change.from)}, now ${formatValue(change.field, change.to)})`;
}

// SHA-256 (FIPS 180-4) over UTF-8 text. Synchronous and dependency-free because this module is
// browser-safe: node:crypto is unavailable here and WebCrypto is asynchronous.
const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Lowercase hex SHA-256 of the UTF-8 encoding of `text`. */
export function sha256Hex(text: string): string {
	const message = new TextEncoder().encode(text);
	const length = Math.ceil((message.length + 9) / 64) * 64;
	const padded = new Uint8Array(length);
	padded.set(message);
	padded[message.length] = 0x80;
	const view = new DataView(padded.buffer);
	view.setUint32(length - 8, Math.floor((message.length * 8) / 2 ** 32));
	view.setUint32(length - 4, (message.length * 8) >>> 0);
	const hash = new Uint32Array([
		0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
	]);
	const w = new Uint32Array(64);
	const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
	for (let offset = 0; offset < length; offset += 64) {
		for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
		for (let i = 16; i < 64; i += 1) {
			const a = w[i - 15] as number;
			const b = w[i - 2] as number;
			const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
			const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
			w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) >>> 0;
		}
		let [a, b, c, d, e, f, g, h] = Array.from(hash) as [number, number, number, number, number, number, number, number];
		for (let i = 0; i < 64; i += 1) {
			const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const t1 = (h + s1 + ((e & f) ^ (~e & g)) + (SHA256_K[i] as number) + (w[i] as number)) >>> 0;
			const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
			h = g;
			g = f;
			f = e;
			e = (d + t1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (t1 + t2) >>> 0;
		}
		const next = [a, b, c, d, e, f, g, h];
		for (let i = 0; i < 8; i += 1) hash[i] = ((hash[i] as number) + (next[i] as number)) >>> 0;
	}
	return [...hash].map((word) => word.toString(16).padStart(8, "0")).join("");
}
