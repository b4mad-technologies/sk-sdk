import { EXIT_OK, EXIT_USAGE, projectOperationCli, runOperationCli, type ExitCode, type SkContext } from "@spellkave/cli-plugin";
import { openPublisherInspection, playerOperatorContext, playerOperatorProfile, type PublisherInspection, type PublisherInspectionOptions } from "@spellkave/host/node";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { tutorialCheck, tutorialCheckOperation, TUTORIAL_IDS } from "./tutorial-operations.ts";

export const TUTORIAL_HELP: readonly string[] = [
	"sk tutorial check — decide whether a world shows a tutorial's end state",
	"Usage: sk tutorial check <id> [<author-profile>]",
	"Without a profile, uses --profile, else the selected AUTHOR context. Needs publisher access.",
	"Exit 0: pass. Exit 1: fail, or a usage or connection error (the record's kind tells them apart).",
	`Tutorials: ${TUTORIAL_IDS.join(", ")}`,
];

/** Host acquisition for `sk tutorial check`; offline tests supply a fake reader. */
export type OpenTutorialReader = (options: PublisherInspectionOptions) => Promise<PublisherInspection>;

/** Parse the command, open the profile's world, run the check and map a failed check to exit 1. */
export async function runTutorialCommand(
	argv: readonly string[], context: SkContext, selectedProfile: string | undefined,
	open: OpenTutorialReader = openPublisherInspection,
): Promise<ExitCode> {
	const [subcommand, tutorial, positional, ...extra] = argv;
	let profile: string, operator: ReturnType<typeof playerOperatorProfile>;
	try {
		if (subcommand !== "check" || tutorial === undefined || extra.length > 0 || argv.some(token => token.startsWith("-")))
			throw new OperationError("configuration", `usage: sk tutorial check <id> [<author-profile>]. Known tutorials: ${TUTORIAL_IDS.join(", ")}.`);
		tutorialCheck(tutorial);
		if (positional !== undefined && selectedProfile !== undefined && positional !== selectedProfile)
			throw new OperationError("configuration", "Pass the profile once: either as an argument or with --profile.");
		const explicit = positional ?? selectedProfile;
		const name = explicit ?? playerOperatorContext(context.host);
		if (name === undefined) throw new OperationError("configuration", "No AUTHOR context selected; pass an author profile or select one with sk config use-context.");
		profile = name;
		operator = playerOperatorProfile(name, context.host, explicit === undefined);
	} catch (error) { return projectOperationCli(tutorialCheckOperation, context, Promise.reject(error)); }
	let passed = false;
	const code = await runOperationCli(tutorialCheckOperation, { tutorial }, context, {
		async acquire(_params, _context, signal) {
			const reader = await open({ url: operator.url, db: operator.db, signal, operatorProfileName: profile, resolveOperatorCredential: operator.resolveOperatorCredential });
			return { world: { kind: "per-call", connection: { url: operator.url, db: operator.db, profile }, client: reader }, close: () => reader.close() };
		},
		render(outcome) {
			if (outcome.kind !== "ok") return;
			passed = outcome.value.pass;
			context.out.record({ kind: "tutorial_check", ...outcome.value });
		},
	});
	return code === EXIT_OK && !passed ? EXIT_USAGE : code;
}
