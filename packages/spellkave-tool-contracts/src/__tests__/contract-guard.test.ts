import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
	ACKNOWLEDGEMENT_INLINE_BYTES,
	ACKNOWLEDGEMENTS_FORMAT,
	type AcknowledgementsFile,
	type BreakingChange,
	type BreakingChangeAcknowledgement,
	CONTRACT_SNAPSHOT_FORMAT,
	type ContractSnapshotFile,
	acknowledgementEntry,
	computeBreakingChanges,
	formatBreakingChange,
	LEGACY_ACKNOWLEDGEMENTS_FORMAT,
	type SerialisedContract,
	sha256Hex,
	staleAcknowledgements,
	unacknowledgedBreakingChanges,
	withoutDescriptions,
} from "../contract-guard";

/** A minimal, valid PLAYER contract — every case below overrides just what it needs. */
function contract(overrides: Partial<SerialisedContract> = {}): SerialisedContract {
	return {
		name: "spellkave_probe",
		label: "Spellkave Probe",
		description: "A probe tool.",
		parameters: {
			type: "object",
			required: [],
			properties: {
				handle: { type: "string", minLength: 2, description: "target handle" },
				kind: {
					anyOf: [
						{ type: "string", const: "a" },
						{ type: "string", const: "b" },
					],
				},
			},
		},
		executionMode: "parallel",
		roles: ["PLAYER"],
		...overrides,
	};
}

function snapshot(tools: readonly SerialisedContract[]): ContractSnapshotFile {
	return {
		format: CONTRACT_SNAPSHOT_FORMAT,
		tools,
		rosters: {
			PLAYER: tools.filter((t) => t.roles.includes("PLAYER")).map((t) => t.name),
			DM: tools.filter((t) => t.roles.includes("DM")).map((t) => t.name),
			AUTHOR: tools.filter((t) => t.roles.includes("AUTHOR")).map((t) => t.name),
		},
	};
}

describe("computeBreakingChanges", () => {
	it("reports nothing against a null baseline (bootstrap: first snapshot)", () => {
		expect(computeBreakingChanges(null, snapshot([contract()]))).toEqual([]);
	});

	it("flags a removed parameter", () => {
		const before = snapshot([contract()]);
		const afterProps = { ...(before.tools[0]?.parameters.properties as Record<string, unknown>) };
		delete afterProps.handle;
		const after = snapshot([
			contract({ parameters: { ...before.tools[0]?.parameters, properties: afterProps } }),
		]);

		const changes = computeBreakingChanges(before, after);
		expect(changes).toContainEqual(
			expect.objectContaining({
				tool: "spellkave_probe",
				field: "parameters.properties.handle",
				description: "parameter removed",
			}),
		);
	});

	it("flags a parameter newly required", () => {
		const before = snapshot([contract()]);
		const after = snapshot([
			contract({
				parameters: { ...before.tools[0]?.parameters, required: ["handle"] },
			}),
		]);

		const changes = computeBreakingChanges(before, after);
		expect(changes).toContainEqual(
			expect.objectContaining({
				tool: "spellkave_probe",
				field: "parameters.required.handle",
				description: "parameter newly required",
			}),
		);
	});

	it("flags an enum/union value removed (narrowed)", () => {
		const before = snapshot([contract()]);
		const beforeProps = before.tools[0]?.parameters.properties as Record<string, unknown>;
		const after = snapshot([
			contract({
				parameters: {
					...before.tools[0]?.parameters,
					properties: {
						...beforeProps,
						kind: { anyOf: [{ type: "string", const: "a" }] },
					},
				},
			}),
		]);

		const changes = computeBreakingChanges(before, after);
		expect(changes).toContainEqual(
			expect.objectContaining({
				tool: "spellkave_probe",
				field: "parameters.properties.kind.enum",
				description: "enum/union value removed",
				from: "b",
			}),
		);
	});

	it("flags a tightened/changed constraint (pattern added)", () => {
		const before = snapshot([contract()]);
		const beforeProps = before.tools[0]?.parameters.properties as Record<string, unknown>;
		const after = snapshot([
			contract({
				parameters: {
					...before.tools[0]?.parameters,
					properties: {
						...beforeProps,
						handle: { type: "string", minLength: 2, pattern: "^h:" },
					},
				},
			}),
		]);

		const changes = computeBreakingChanges(before, after);
		expect(changes).toContainEqual(
			expect.objectContaining({
				tool: "spellkave_probe",
				field: "parameters.properties.handle.pattern",
				description: "constraint changed",
				from: undefined,
				to: "^h:",
			}),
		);
	});

	it("flags a removed/renamed tool and a dropped roster membership", () => {
		const before = snapshot([contract({ name: "spellkave_gone" })]);
		const after = snapshot([]);

		const changes = computeBreakingChanges(before, after);
		expect(changes).toContainEqual(
			expect.objectContaining({
				tool: "spellkave_gone",
				field: "<tool>",
				description: "tool removed or renamed",
			}),
		);
		expect(changes).toContainEqual(
			expect.objectContaining({ tool: "spellkave_gone", field: "roles.PLAYER" }),
		);
	});

	it("does NOT flag a description-only change", () => {
		const before = snapshot([contract({ description: "Before text." })]);
		const after = snapshot([contract({ description: "After text, much longer and different." })]);
		expect(computeBreakingChanges(before, after)).toEqual([]);
	});

	it("does NOT flag an added optional parameter or a new tool", () => {
		const before = snapshot([contract()]);
		const beforeProps = before.tools[0]?.parameters.properties as Record<string, unknown>;
		const after = snapshot([
			contract({
				parameters: {
					...before.tools[0]?.parameters,
					properties: { ...beforeProps, extra: { type: "string" } },
				},
			}),
			contract({ name: "spellkave_new_tool" }),
		]);
		expect(computeBreakingChanges(before, after)).toEqual([]);
	});
});

describe("unacknowledgedBreakingChanges", () => {
	it("filters out a change with a matching (tool, field, from, to) acknowledgement", () => {
		const before = snapshot([contract()]);
		const after = snapshot([
			contract({ parameters: { ...before.tools[0]?.parameters, required: ["handle"] } }),
		]);
		const changes = computeBreakingChanges(before, after);
		expect(changes).toHaveLength(1);

		const acknowledgements: AcknowledgementsFile = {
			format: ACKNOWLEDGEMENTS_FORMAT,
			entries: [
				{
					tool: changes[0]?.tool as string,
					field: changes[0]?.field as string,
					from: changes[0]?.from,
					to: changes[0]?.to,
					reason: "test probe",
					acknowledgedAt: "2026-01-01T00:00:00.000Z",
				},
			],
		};
		expect(unacknowledgedBreakingChanges(changes, acknowledgements)).toEqual([]);
	});

	it("does not let an acknowledgement for a different value cover a new change", () => {
		const before = snapshot([contract()]);
		const after = snapshot([
			contract({ parameters: { ...before.tools[0]?.parameters, required: ["handle"] } }),
		]);
		const changes = computeBreakingChanges(before, after);

		const acknowledgements: AcknowledgementsFile = {
			format: ACKNOWLEDGEMENTS_FORMAT,
			entries: [
				{
					tool: "spellkave_probe",
					field: "parameters.required.handle",
					from: true, // wrong `from` value — must not match
					to: true,
					reason: "stale entry",
					acknowledgedAt: "2026-01-01T00:00:00.000Z",
				},
			],
		};
		expect(unacknowledgedBreakingChanges(changes, acknowledgements)).toEqual(changes);
	});
});

/** Probe contract whose `kind` union branches carry descriptions, like real TypeBox output. */
function described(kindDescription: string, values = ["a", "b"]): SerialisedContract {
	return contract({
		parameters: {
			type: "object",
			required: [],
			properties: {
				description: { type: "string", description: "a parameter NAMED description" },
				kind: {
					anyOf: values.map((value) => ({
						type: "string",
						const: value,
						description: `${kindDescription} ${value}`,
					})),
				},
				target: {
					anyOf: [
						{ type: "string", description: `${kindDescription} handle` },
						{ type: "object", properties: { id: { type: "string" } }, description: kindDescription },
					],
				},
			},
		},
	});
}

describe("description text is not part of the contract", () => {
	it("does NOT flag a description-only edit inside union branches", () => {
		const before = snapshot([described("Old wording for")]);
		const after = snapshot([described("Completely rewritten wording for")]);
		expect(computeBreakingChanges(before, after)).toEqual([]);
	});

	it("still flags a removed union value when its branches carry descriptions", () => {
		const before = snapshot([described("Same")]);
		const after = snapshot([described("Same", ["a"])]);
		expect(computeBreakingChanges(before, after)).toEqual([
			expect.objectContaining({ field: "parameters.properties.kind.enum", from: "b" }),
		]);
	});

	it("strips description annotations but keeps a property named description and instance data", () => {
		expect(
			withoutDescriptions({
				description: "annotation",
				properties: { description: { type: "string", description: "annotation" } },
				const: { description: "data" },
				enum: [{ description: "data" }],
			}),
		).toEqual({
			properties: { description: { type: "string" } },
			const: { description: "data" },
			enum: [{ description: "data" }],
		});
	});

	it("flags removing a parameter named description", () => {
		const before = snapshot([described("Same")]);
		const parameters = structuredClone(before.tools[0]?.parameters) as Record<string, unknown>;
		delete (parameters.properties as Record<string, unknown>).description;
		const after = snapshot([contract({ parameters })]);
		expect(computeBreakingChanges(before, after)).toEqual([
			expect.objectContaining({ field: "parameters.properties.description", description: "parameter removed" }),
		]);
	});
});

const LARGE_UNION = Array.from({ length: 12 }, (_, index) => ({
	type: "object",
	properties: { primitive: { const: `Primitive${index}` }, amount: { type: "integer", minimum: 0 } },
	required: ["primitive"],
	description: `Effect number ${index}.`,
}));

function largeChange(union: readonly object[] = LARGE_UNION): BreakingChange {
	return {
		tool: "spellkave_probe",
		field: "parameters.properties.effect.anyOf",
		description: "union shape changed",
		from: undefined,
		to: union,
	};
}

function file(entries: BreakingChangeAcknowledgement[]): AcknowledgementsFile {
	return { format: ACKNOWLEDGEMENTS_FORMAT, entries };
}

describe("acknowledgement by digest", () => {
	it("computes SHA-256 like node:crypto", () => {
		for (const text of ["", "abc", "x".repeat(55), "x".repeat(64), "ü€😀".repeat(100)]) {
			expect(sha256Hex(text)).toBe(createHash("sha256").update(text).digest("hex"));
		}
	});

	it("stores a large value as a digest with a hint, and the digest matches the change", () => {
		const entry = acknowledgementEntry(largeChange(), "probe", "2026-01-01T00:00:00.000Z");
		expect(entry).not.toHaveProperty("to");
		expect(entry).not.toHaveProperty("from");
		expect(entry.toDigest).toEqual({
			sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
			summary: expect.stringMatching(/^12-item array, \d+ bytes$/),
			variants: LARGE_UNION.map((_, index) => `primitive: "Primitive${index}"`),
		});
		expect(JSON.stringify(entry).length).toBeLessThan(1200);
		expect(unacknowledgedBreakingChanges([largeChange()], file([entry]))).toEqual([]);
	});

	it("is exactly as strict as the full value: any non-description edit needs a new acknowledgement", () => {
		const entry = acknowledgementEntry(largeChange(), "probe", "2026-01-01T00:00:00.000Z");
		const tightened = structuredClone(LARGE_UNION);
		(tightened[7]?.properties.amount as Record<string, unknown>).minimum = 1;
		expect(unacknowledgedBreakingChanges([largeChange(tightened)], file([entry]))).toHaveLength(1);
		expect(unacknowledgedBreakingChanges([largeChange(LARGE_UNION.slice(1))], file([entry]))).toHaveLength(1);
	});

	it("keeps matching after a wording edit inside the acknowledged value", () => {
		const entry = acknowledgementEntry(largeChange(), "probe", "2026-01-01T00:00:00.000Z");
		const reworded = LARGE_UNION.map((variant) => ({ ...variant, description: "New text." }));
		expect(unacknowledgedBreakingChanges([largeChange(reworded)], file([entry]))).toEqual([]);
	});

	it("stores short values inline without descriptions", () => {
		const change: BreakingChange = {
			tool: "spellkave_probe",
			field: "parameters.properties.handle",
			description: "parameter removed",
			from: { type: "string", minLength: 2, description: "target handle" },
			to: undefined,
		};
		const entry = acknowledgementEntry(change, "probe", "2026-01-01T00:00:00.000Z");
		expect(entry).toEqual({
			tool: "spellkave_probe",
			field: "parameters.properties.handle",
			from: { type: "string", minLength: 2 },
			reason: "probe",
			acknowledgedAt: "2026-01-01T00:00:00.000Z",
		});
		expect(unacknowledgedBreakingChanges([change], file([entry]))).toEqual([]);
	});

	it("matches a legacy entry with full inline values the same way", () => {
		const legacy: AcknowledgementsFile = {
			format: LEGACY_ACKNOWLEDGEMENTS_FORMAT,
			entries: [{ ...largeChange(), reason: "probe", acknowledgedAt: "2026-01-01T00:00:00.000Z" }],
		};
		expect(unacknowledgedBreakingChanges([largeChange()], legacy)).toEqual([]);
	});

	it("prints a large value as a hint, not as a schema dump", () => {
		const line = formatBreakingChange(largeChange());
		expect(line).toMatch(/was absent, now <12-item array, \d+ bytes>/);
		expect(line.length).toBeLessThan(200);
	});

	it("keeps every committed acknowledgement in its compact stored form", () => {
		const committed = JSON.parse(
			readFileSync(new URL("../tool-contracts.breaking-acknowledged.json", import.meta.url), "utf8"),
		) as AcknowledgementsFile;
		expect(committed.format).toBe(ACKNOWLEDGEMENTS_FORMAT);
		for (const entry of committed.entries) {
			expect(acknowledgementEntry(entry, entry.reason, entry.acknowledgedAt)).toEqual(entry);
			for (const side of [entry.from, entry.to]) {
				if (side !== undefined) {
					expect(new TextEncoder().encode(JSON.stringify(side)).length).toBeLessThanOrEqual(
						ACKNOWLEDGEMENT_INLINE_BYTES,
					);
				}
			}
		}
	});
});

describe("staleAcknowledgements", () => {
	const at = "2026-01-01T00:00:00.000Z";
	const live = largeChange();
	const matching = acknowledgementEntry(live, "current change", at);
	const merged = acknowledgementEntry(
		{ tool: "spellkave_gone", field: "<tool>", from: "spellkave_gone" },
		"merged earlier",
		at,
	);
	const intermediate = acknowledgementEntry(
		{ tool: "spellkave_probe", field: "parameters.properties.effect.anyOf", to: LARGE_UNION.slice(2) },
		"superseded draft",
		at,
	);

	it("reports only entries added since the merge base that match no change", () => {
		const current = file([merged, matching, intermediate]);
		expect(staleAcknowledgements([live], current, file([merged]))).toEqual([intermediate]);
	});

	it("never reports entries already present at the merge base, so a merge does not touch the file", () => {
		expect(staleAcknowledgements([], file([merged]), file([merged]))).toEqual([]);
	});
});

describe("check-compat base commit", () => {
	// Includes pnpm/tsx startup and the schema generator's TypeScript import.
	// Concurrent CI suites can exceed Vitest's default 5 s before Git rejects the ref.
	const CHECK_COMPAT_TIMEOUT_MS = 30_000;
	it("fails on a commit that does not exist instead of passing with nothing to compare", () => {
		const run = spawnSync(
			"pnpm",
			["exec", "tsx", "scripts/check-contract-compat.ts", "--base-commit", "0123456789abcdef0123456789abcdef01234567"],
			{ cwd: resolve(import.meta.dirname, "../.."), encoding: "utf8" },
		);
		expect(run.status).toBe(1);
		expect(run.stderr).toMatch(/unknown commit '0123456789abcdef0123456789abcdef01234567'/);
	}, CHECK_COMPAT_TIMEOUT_MS);
});
