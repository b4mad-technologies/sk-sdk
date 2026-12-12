import { Type, type TSchema } from "typebox";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import { previewRestore, restoreGrants, type AuthorToolContext, type GrantArtifact } from "@spellkave/author-tools";
import type { Response } from "@spellkave/host/node";
import { HOST_CODES, type HostCode } from "@spellkave/world-model";
import { isOperationError, defineOperation, OperationError, type Operation, type OperationContext, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import { isRosterToolResult, projectRosterResponse, type RosterOperationCode } from "@spellkave/tool-contracts/runtime";

type Result = AgentToolResult<unknown>;
/** Local transport attachment only; close must never shut down the held PLAYER session. */
export interface PlayerSessionAttachment {
	invoke(tool: string, params: unknown, signal: AbortSignal): Promise<Response<Result>>;
	close(): void | Promise<void>;
}
/** An invocation ledger retains delivery metadata on both success and failure. */
export interface PlayerInvocation { readonly attachment: PlayerSessionAttachment; response?: Response<Result> }
/** One daemon request is a native held-session operation, not a numeric command callback. */
export function playerRequestOperation(definition: { name: string; description: string; parameters: TSchema }) {
	return defineOperation<TSchema, Result, "session", PlayerInvocation, RosterOperationCode>({
		...definition, world: "session", rejections: [...Object.keys(HOST_CODES) as HostCode[], "rejected", "unobserved"],
		async run(params, { world, signal }) {
			const invocation = world.client;
			let response: Response<Result>;
			try { response = invocation.response = await invocation.attachment.invoke(definition.name, params, signal); }
			catch (error) { throw isOperationError(error) ? error : new OperationError("connection", error instanceof Error ? error.message : String(error), { cause: error }); }
			if (response.ok && !isRosterToolResult(response.result)) throw new OperationError("connection", "The PLAYER session daemon returned a malformed tool result.");
			return projectRosterResponse(response);
		},
	});
}
const restoreParameters = Type.Object({ path: Type.String(), rebase: Type.Boolean(), apply: Type.Boolean() });
type RestoreValue = Awaited<ReturnType<typeof restoreGrants>> | { ok: true; preview: Awaited<ReturnType<typeof previewRestore>> };
type RestoreOutcome = Extract<OperationOutcome<RestoreValue>, { kind: "ok" }> | { kind: "rejected"; code: "grant_restore_refused"; message: string; result: RestoreValue };
interface RestoreOperation extends Operation<typeof restoreParameters, RestoreValue, "per-call", AuthorToolContext, "grant_restore_refused"> {
	run(params: { path: string; rebase: boolean; apply: boolean }, ctx: OperationContext<"per-call", AuthorToolContext>): Promise<RestoreOutcome>;
}
/** Preview/apply a grant artifact using an acquired caller-authority grant. */
export const grantRestoreOperation = defineOperation({ world: "per-call", name: "grants-restore", description: "Preview or restore a grant artifact", parameters: restoreParameters,
	rejections: ["grant_restore_refused"] as const,
	async run(params, ctx: OperationContext<"per-call", AuthorToolContext>): Promise<RestoreOutcome> {
		let artifact: GrantArtifact;
		try {
			const text = ctx.host.readFile(params.path);
			if (text === null) throw new Error(`Cannot read grant artifact ${params.path}.`);
			artifact = JSON.parse(text) as GrantArtifact;
		} catch (error) { throw new OperationError("filesystem", error instanceof Error ? error.message : String(error), { cause: error }); }
		const prepared = await previewRestore(ctx.world.client, artifact, params.rebase);
		if (ctx.signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
		const value = params.apply ? await restoreGrants(ctx.world.client, prepared) : { ok: true as const, preview: prepared };
		return value.ok === false ? { kind: "rejected", code: "grant_restore_refused", message: "The grant restore was refused.", result: value } : { kind: "ok", value };
	} }) as RestoreOperation;
/** Retain the complete restore value in either native outcome arm. */
export function grantRestoreValue(outcome: OperationOutcome<RestoreValue, "grant_restore_refused">): RestoreValue {
	return outcome.kind === "ok" ? outcome.value : (outcome as Extract<RestoreOutcome, { kind: "rejected" }>).result;
}
