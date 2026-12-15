import type { Static } from "typebox";
import { createWorldOperations, createNodeWorldServices, type WorldManagementServices } from "@spellkave/host/node";
import { projectOperationCli, runOperationCli, type SkContext } from "@spellkave/cli-plugin";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { deriveFlags, parseToolArgs } from "./args.ts";

export const WORLD_HELP = [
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
	"The operator creates and deletes hosted worlds. Local lifecycle: sk node (world-node >= 4.3.0).",
	"Exits: add/list status 0 (including neither and unreachable worlds after saving); reset success 0, world refusal 2; usage/local/connection errors and create/delete 1.",
	"--format json emits world_add / world_list / world_reset records; reset counters are decimal strings, timestamps are ISO dates or null.",
].join("\n");

export async function runWorldCommand(argv: string[], context: SkContext, loginProfile?: string, services?: WorldManagementServices) {
	const operations = createWorldOperations(services ?? createNodeWorldServices(context.host, loginProfile));
	const [verb, ...rest] = argv;
	try {
		if (verb === "create" || verb === "delete") throw new OperationError("configuration", "the operator creates and deletes hosted worlds");
		if (verb === "add") {
			const params = parseToolArgs(deriveFlags(operations.add.parameters), rest, ["database"]) as Static<typeof operations.add.parameters>;
			return await runOperationCli(operations.add, params, context, { render(outcome) { if (outcome.kind === "ok") context.out.record({ kind: "world_add", ...outcome.value }); } });
		}
		if (verb === "list") {
			const params = parseToolArgs(deriveFlags(operations.list.parameters), rest);
			return await runOperationCli(operations.list, params, context, { render(outcome) { if (outcome.kind === "ok") context.out.record({ kind: "world_list", ...outcome.value }); } });
		}
		if (verb === "reset") {
			const params = parseToolArgs(deriveFlags(operations.reset.parameters), rest, ["profile"]) as Static<typeof operations.reset.parameters>;
			return await runOperationCli(operations.reset, params, context, { render(outcome) { if (outcome.kind === "ok") context.out.record({ kind: "world_reset", ...outcome.value }); else context.out.record({ kind: "operation_result", operation: operations.reset.name, outcome }); } });
		}
		throw new OperationError("configuration", WORLD_HELP);
	} catch (error) {
		return projectOperationCli({ name: `world-${verb ?? "help"}` }, context, Promise.reject(error));
	}
}
