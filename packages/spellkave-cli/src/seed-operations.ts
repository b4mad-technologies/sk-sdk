import { Type, type Static } from "typebox";
import { isOperationError, defineOperation, OperationError, type Operation, type OperationContext } from "@spellkave/tool-contracts/operation";
import type { FlattenedSeedRoot, SeedRootRecord, SeedRunResult, SeedTarget, applySeedRoots } from "./seed.ts";
import type { FileOperationOutcome } from "./file-operations.ts";
import { UsageError } from "./args.ts";

const parameters = Type.Object({ roots: Type.Array(Type.String(), { minItems: 1 }), tolerateApplied: Type.Boolean(),
	/** Skip the check that refuses a root which would delete authored entities. */
	replace: Type.Optional(Type.Boolean()) });
/** Explicit input/apply services; opening and closing the target belong to the host. */
export interface SeedServices {
	flatten(root: string, signal: AbortSignal): Promise<FlattenedSeedRoot>;
	apply: typeof applySeedRoots;
}
/** Durable seed value: all observed root records and the requested root count. */
export interface SeedOperationValue extends SeedRunResult { total: number; db?: string; dryRun?: true }
/** One per-call grant; its progress ledger also makes cleanup failures lossless. */
export interface SeedInvocation {
	readonly target: SeedTarget;
	readonly roots: readonly FlattenedSeedRoot[];
	readonly records: SeedRootRecord[];
	readonly db: string;
}
/** A seed refusal retains the full result without adding fields to the base outcome. */
export interface SeedOperation extends Operation<typeof parameters, SeedOperationValue, "per-call", SeedInvocation, "seed_refused"> {
	run(params: Static<typeof parameters>, context: OperationContext<"per-call", SeedInvocation>): Promise<FileOperationOutcome<SeedOperationValue, "seed_refused">>;
}

/** Parse/flatten every root before the host opens a world. */
export async function prepareSeedRoots(services: SeedServices, roots: readonly string[], signal: AbortSignal): Promise<FlattenedSeedRoot[]> {
	const prepared: FlattenedSeedRoot[] = [];
	try {
		for (const root of roots) {
			if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
			prepared.push(await services.flatten(root, signal));
		}
		if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
		return prepared;
	} catch (error) {
		if (isOperationError(error)) throw error;
		throw new OperationError(error instanceof UsageError ? "configuration" : "filesystem", error instanceof Error ? error.message : String(error), { cause: error });
	}
}

/** Preserve known writes on body/cleanup cancellation or transport failure; the exit remains 1. */
export function seedInvocationError(error: unknown, invocation: SeedInvocation, signal: AbortSignal): OperationError {
	const value: SeedOperationValue = { ok: false, roots: [...invocation.records], total: invocation.roots.length, db: invocation.db };
	const applied = value.roots.filter(root => root.status === "applied");
	const detail = signal.aborted ? "Operation cancelled." : error instanceof Error ? error.message : String(error);
	const message = applied.length === 0 ? detail
		: `Seed ${signal.aborted ? "cancelled" : "failed"} after ${applied.length} of ${value.total} roots applied: ${applied.map(root => root.root).join(", ")}. ${detail}`;
	return new OperationError(signal.aborted ? "aborted" : "connection", message, { cause: value });
}
/** Host cleanup, including partial-write diagnostics if close fails or cancellation arrives during close. */
export async function closeSeedInvocation(invocation: SeedInvocation, signal: AbortSignal): Promise<void> {
	try { await invocation.target.close(); }
	catch (error) { throw seedInvocationError(error, invocation, signal); }
	if (signal.aborted) throw seedInvocationError(new Error("Operation cancelled."), invocation, signal);
}

/** Build world-free planning and per-call application operations over injected effects. */
export function createSeedOperations(services: SeedServices) {
	const seed = defineOperation({ world: "per-call", name: "seed", description: "Apply prepared seed roots", parameters,
		rejections: ["seed_refused"] as const,
		async run(params, context: OperationContext<"per-call", SeedInvocation>): Promise<FileOperationOutcome<SeedOperationValue, "seed_refused">> {
			const invocation = context.world.client;
			if (invocation.roots.length !== params.roots.length || invocation.roots.some((root, index) => root.root !== params.roots[index]))
				throw new OperationError("configuration", "Seed grant does not match the requested roots.");
			try {
				const result = await services.apply(invocation.target, invocation.roots, { tolerateApplied: params.tolerateApplied, replace: params.replace === true, signal: context.signal,
					onRoot(record) {
						invocation.records.push(record);
						context.progress?.({ message: `Seed root ${record.root}: ${record.status}${record.detail ? ` — ${record.detail}` : ""}` });
					} });
				invocation.records.splice(0, invocation.records.length, ...result.roots);
				if (context.signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
				const value = { ...result, total: invocation.roots.length, db: invocation.db };
				return result.ok ? { kind: "ok", value } : { kind: "rejected", code: "seed_refused", message: "A seed root was refused.", result: value };
			} catch (error) { throw seedInvocationError(error, invocation, context.signal); }
		} }) as SeedOperation;
	return {
		seed,
		dryRun: defineOperation({ world: "none", name: "seed-plan", description: "Plan seed roots without a world", parameters,
			async run(params, { signal }) {
				const prepared = await prepareSeedRoots(services, params.roots, signal);
				const value: SeedOperationValue = { ok: true, dryRun: true, total: prepared.length, roots: prepared.map(root => ({ kind: "seed_root", root: root.root,
					includes: root.includes.length, bytes: root.bytes, sha256: root.sha256, status: "planned" })) };
				return { kind: "ok", value };
			} }),
	};
}
