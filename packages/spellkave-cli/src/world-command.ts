import type { TSchema } from "typebox";
import type { Operation } from "@spellkave/tool-contracts/operation";
import { hostedOperation, hostedRoutes, createWorldOperations, createNodeWorldServices, type WorldManagementServices } from "@spellkave/host/node";
import { defineGroup, operationVerb, projectOperationCli, runOperationCli, type CliRenderOptions, type SkContext } from "@spellkave/cli-plugin";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { deriveFlags, parseToolArgs } from "./args.ts";

const defaultLocalList = true;
export const inventoryPath = ["world", "list"] as const;
const listFlags = new Set(["--local", "--hosted"]);
const apiHelp = [
	"Use --profile before the command. --api-url <https-origin> overrides [login].api_url (default https://api.spellkave.com).",
	"Production and test API origins are trusted. Other HTTPS origins require --allow-custom-api and a personal login.",
	"Writes accept --request-id <32 lowercase hex digits>. Reuse it for retries of the same request.",
	"Exit 0 on success, 2 on API refusal, 1 on usage, credential or transport failure.",
];
export const MACHINE_HELP = [
	"sk machine list",
	"sk machine create <name> --secret-file <new-file>",
	"sk machine secret add <application> --secret-file <new-file>",
	"sk machine secret retire <application> <secret-id> --confirm <secret-id>",
	"sk machine remove <application> --confirm <application>",
	"New secrets are delivered once to an exclusive mode 0600 file. Removal does not revoke world grants.",
	...apiHelp,
].join("\n");

export const WORLD_HELP = [
	"sk world create [name] --owner <user-id> --server-version <vX.Y.Z>",
	"sk world add <database> [--profile <name>] [--url <url>]",
	"sk world list [--hosted]",
	"sk world show <name>",
	"sk world owner set <name> --owner <user-id> [--confirm <identity>]",
	"sk world owner set <name> --owner none --confirm <identity>",
	"sk world readers set <name> --file <readers.json> --confirm <identity>",
	"sk world withdraw|restore|delete <name> --confirm <identity>",
	...apiHelp,
	"sk world reset <profile> --confirm <database>",
	"Add uses the current sk login credential and settings; the URL defaults to its resource (audience). Sign in first with sk login.",
	"--url overrides the world URL: HTTPS, or HTTP on exactly 127.0.0.1, localhost or [::1]; no credentials, query or fragment.",
	"After saving, an unreachable world is reported with reachable: false and exit 0; cancellation remains an error.",
	"The profile name defaults to the database name. Another URL or database is never overwritten.",
	"--profile before world selects the login profile (default: default); after add it names the destination.",
	"List defaults to " + (defaultLocalList ? "local profiles" : "the hosted API") + ". Local results use world_list. Use --hosted for hosted_world_list.",
	"Reset requires world admin authority and the profile's exact database name; local and hosted worlds are supported.",
	"Reset clears content and seats; existing connections stay open and clients must re-seat after content is loaded.",
	"Local lifecycle: sk node (world-node >= 4.3.0).",
].join("\n");

function managementOutput(operation: string, kind: string): CliRenderOptions<object, string> {
	return {
		render(outcome, { out }) {
			if (outcome.kind === "ok") return out.record({ kind, ...outcome.value });
			const { requestId, ...rejection } = outcome as typeof outcome & { requestId?: string };
			out.record({ kind: "operation_result", operation, outcome: rejection, ...(requestId ? { requestId } : {}) });
		},
		renderError(error, { out }, record) {
			out.record("requestId" in error ? { ...record, requestId: error.requestId } : record);
		},
	};
}

export const machineCommand = {
	name: "machine",
	help: MACHINE_HELP,
	create({ worldServices }: { worldServices: () => WorldManagementServices }) {
		const services = worldServices();
		function verb(name: string, key = "machine-" + name) {
			const operation = hostedOperation(key, services);
			return { ...operationVerb(operation, {
				positionals: hostedRoutes[key]!.positionals,
				...managementOutput(operation.name, key.replaceAll("-", "_")),
			}), name };
		}
		return defineGroup({ name: "machine", description: "Manage machine applications", children: [
			verb("list"), verb("create"), verb("remove"),
			defineGroup({ name: "secret", description: "Rotate application secrets", children: [
				verb("add", "machine-secret-add"), verb("retire", "machine-secret-retire"),
			] }),
		] });
	},
};

export async function runWorldCommand(argv: string[], context: SkContext, loginProfile?: string, services?: WorldManagementServices) {
	const source = services ?? createNodeWorldServices(context.host, loginProfile);
	const args = argv.slice();
	const leading = args[0];
	if (leading && listFlags.has(leading) && args[1] === inventoryPath[1]) args.push(args.shift()!);
	const [verb, ...rest] = args;
	try {
		const selectors = verb === "list" ? rest.filter(arg => listFlags.has(arg)) : [];
		if (selectors.length > 1) throw new OperationError("configuration", "Choose one of --local and --hosted.");
		const localList = verb === "list" && (selectors.length ? selectors[0] === "--local" : defaultLocalList);
		if (selectors.length) rest.splice(rest.indexOf(selectors[0]!), 1);
		const local = (verb === "add" || verb === "reset" || localList);
		const nested = verb === "owner" || verb === "readers";
		const key = ["world", verb, ...(nested ? [rest.shift()] : [])].join("-");
		const spec = Object.hasOwn(hostedRoutes, key) ? hostedRoutes[key] : undefined;
		if (!local && (!spec || verb?.includes("-"))) throw new OperationError("configuration", WORLD_HELP);
		const operation: Operation<TSchema, object, "none", unknown, string> = local
			? createWorldOperations(source)[verb as "add" | "reset" | "list"] : hostedOperation(key, source);
		const positionals = local ? verb === "add" ? ["database"] : verb === "reset" ? ["profile"] : [] : spec!.positionals;
		const params = parseToolArgs(deriveFlags(operation.parameters), rest, positionals);
		const kind = key === "world-list" && !localList ? "hosted_world_list" : key.replaceAll("-", "_");
		return await runOperationCli(operation, params, context, managementOutput(operation.name, kind));
	} catch (error) {
		return projectOperationCli({ name: "world-" + (verb ?? "help") }, context, Promise.reject(error));
	}
}
