import { expect } from "vitest";
import { OperationError, ToolArgumentValidationError } from "../../packages/spellkave-tool-contracts/src/operation.ts";
import { adapterConformance, context } from "../lib/adapter-conformance-fixtures.ts";

adapterConformance("TypeScript import", {
	async call(operation, params, options = {}) {
		const invocation = { ...context(options.signal), ...(options.progress ? { progress: options.progress } : {}),
			...(operation.world === "none" ? {} : { world: { kind: operation.world, connection: { url: "memory", db: "test", profile: undefined }, client: {} } }) };
		try {
			const outcome = await operation.run(params, invocation as never);
			if (outcome.kind === "ok") return { status: "ok", value: outcome.value };
			expect(outcome).toMatchObject({ kind: "rejected", code: "rejected", message: "Not permitted" });
			return { status: "rejected" };
		} catch (error) {
			expect(error instanceof OperationError || error instanceof ToolArgumentValidationError).toBe(true);
			if (error instanceof OperationError) expect(error).toMatchObject({ reason: expect.stringMatching(/^(connection|aborted)$/), message: expect.stringMatching(/Offline|Cancelled|aborted/i) });
			return { status: "error", error };
		}
	},
});
