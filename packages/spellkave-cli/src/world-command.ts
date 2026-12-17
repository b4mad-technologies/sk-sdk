import type { TSchema } from "typebox";
import type { Operation } from "@spellkave/tool-contracts/operation";
import { createWorldOperations, createNodeWorldServices, type WorldManagementServices } from "@spellkave/host/node";
import { projectOperationCli, runOperationCli, type SkContext } from "@spellkave/cli-plugin";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { deriveFlags, parseToolArgs } from "./args.ts";

export const WORLD_HELP = [
	"sk world create --target test|prod    private test pilot only, production requires an operator",
	"sk world add <database> [--profile <name>] [--url <url>]",
	"sk world list",
	"sk world reset <profile> --confirm <database>",
	"Add uses the current sk login credential and settings; the URL defaults to its resource (audience). Sign in first with sk login.",
	"--url overrides the world URL: HTTPS, or HTTP on exactly 127.0.0.1, localhost or [::1]; no credentials, query or fragment.",
	"After saving, an unreachable world is reported with reachable: false and exit 0; cancellation remains an error.",
	"The profile name defaults to the database name. Another URL or database is never overwritten.",
	"--profile before world selects the login profile (default: default); after add it names the destination.",
	"List reports owner / publisher / neither for reachable profiles and marks unreachable worlds.",
	"Reset requires world admin authority and the profile's exact database name; local and hosted worlds are supported.",
	"Reset clears content and seats; existing connections stay open and clients must re-seat after content is loaded.",
	"The operator deletes hosted worlds. Local lifecycle: sk node (world-node >= 4.3.0).",
	"Exits: add/list status 0 (including neither and unreachable worlds after saving); create/reset success 0, refusal 2; usage/local/connection errors and delete 1.",
	"--format json emits world_create / world_add / world_list / world_reset records; reset counters are decimal strings, timestamps are ISO dates or null.",
].join("\n");

export async function runWorldCommand(argv: string[], context: SkContext, loginProfile?: string, services?: WorldManagementServices) {
	const operations = createWorldOperations(services ?? createNodeWorldServices(context.host, loginProfile));
	const [verb, ...rest] = argv;
	try {
		if (verb === "delete") throw new OperationError("configuration", "the operator deletes hosted worlds");
		const positionals: Partial<Record<keyof typeof operations, string[]>> = { add: ["database"], reset: ["profile"] };
		if (!verb || !Object.hasOwn(operations, verb)) throw new OperationError("configuration", WORLD_HELP);
		const key = verb as keyof typeof operations;
		const operation: Operation<TSchema, object, "none", unknown, string> = operations[key];
		const params = parseToolArgs(deriveFlags(operation.parameters), rest, positionals[key]);
		return await runOperationCli(operation, params, context, { render(outcome) {
			context.out.record(outcome.kind === "ok" ? { kind: "world_" + key, ...outcome.value }
				: { kind: "operation_result", operation: operation.name, outcome });
		} });
	} catch (error) {
		return projectOperationCli({ name: `world-${verb ?? "help"}` }, context, Promise.reject(error));
	}
}
