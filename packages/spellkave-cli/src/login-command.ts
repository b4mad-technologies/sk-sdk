import { spawn } from "node:child_process";
import { createLoginOperations } from "@spellkave/host/node";
import { OperationError } from "@spellkave/tool-contracts/operation";
import type { SkContext } from "@spellkave/cli-plugin";
import { deriveFlags, parseToolArgs } from "./args.ts";
import { runOperationCli } from "@spellkave/cli-plugin";

/** Public login/logout command syntax and identity limitations. */
export const LOGIN_HELP = "sk login [--profile <name>] [--issuer <url>] [--client-id <id>] [--audience <aud>] [--no-browser] [--seed-file <path|->] [--client-credentials] [--client-secret-file <path> | --client-secret-env <name>] [--resource <uri>] [--force]\nsk logout [--profile <name>]\nProfile defaults to 'default'. No flags needed for the hosted service; flags override profile [login] settings. Other issuers require --client-id and --audience or profile settings.\nFor a person use the world URL as --audience. The first hosted management command silently requests its own API audience.\n--seed-file imports private JSON without a browser; - reads stdin. The seed refresh token is consumed.\n--client-credentials signs in a machine without a browser; requires client ID, expected audience and a secret file/environment binding reference. No secret value flags.\n--resource optionally requests a machine OAuth resource; it is separate from the expected --audience.\n--force approves replacing the signed-in identity and reports the previous issuer/subject.\nTokens stay in a private file. Login grants no role or seat. The hex world identity comes from a later world handshake.\n--format json emits a safe result record; browser instructions go to stderr.";
function openBrowser(url: string) {
	const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "rundll32" : "xdg-open";
	const child = spawn(command, process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url], { stdio: "ignore", detached: true });
	child.on("error", () => {}); child.unref();
}
/** Adapt CLI flags, browser instructions and output to shared profile operations. */
export async function runLoginCommand(command: "login" | "logout", argv: string[], selectedProfile: string | undefined, context: SkContext) {
	const operations = createLoginOperations({
		notice: ({ verification_uri, user_code }) => context.out.err(`Open ${verification_uri}${user_code ? ` and enter code ${user_code}` : ""}`),
		openBrowser,
	});
	const operation = operations[command];
	let params: Record<string, unknown>;
	try { params = parseToolArgs(deriveFlags(operation.parameters), argv); }
	catch { throw new OperationError("configuration", "Invalid login/logout arguments. Run sk help login for supported flags; secret values must never be passed as arguments."); }
	params.profile ??= selectedProfile ?? "default";
	if (selectedProfile && params.profile !== selectedProfile) throw new OperationError("configuration", "Conflicting --profile selections.");
	// Each operation has its own schema; the invocation validates before executing it.
	return runOperationCli(operation as typeof operations.login, params as { profile: string; issuer?: string; client_id?: string; audience?: string; no_browser?: boolean; seed_file?: string; force?: boolean }, context, {
		render(outcome) {
			if (outcome.kind === "ok") {
				context.out.record({ kind: command, ...outcome.value });
				if ("replaced_identity" in outcome.value && outcome.value.replaced_identity) context.out.hint(`Replaced identity: issuer ${outcome.value.replaced_identity.issuer}, subject ${outcome.value.replaced_identity.subject}.`);
				if ("seed_consumed" in outcome.value && outcome.value.seed_consumed) context.out.hint("Seed consumed: its refresh token was spent. Keep this persona home private; obtain a new grant to re-seed. The seed input was not modified.");
				if (command === "login") context.out.hint("Issuer and subject identify this sign-in. The hex world identity comes from the authenticated world handshake; configure a world and attach a role/seat next.");
			}
		},
	});
}
