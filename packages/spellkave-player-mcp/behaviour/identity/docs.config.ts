// What authkit-refresh-token tells the generators of @spellkave/scenario-kit.
// The binary has no command list: its surface is one optional argument and
// two env variables, read at the top of src/identity/bin/authkit-refresh-token.ts.
import { defineDocs } from "@spellkave/scenario-kit/docs";

export default defineDocs({
	scope: "identity",
	readme: false,
	guideScript: "guide:identity",
	docs: { guide: "identity-guide.md", evidence: "identity-scenarios.md" },
	binary: "authkit-refresh-token",
	tagline:
		"Identity, auth, rate-limit and world-catalog helpers for the gateway services, and `authkit-refresh-token`, which mints a simulated player's AuthKit access token (ADR-0124 D-7).",
	commands: () => [
		{
			usage: "authkit-refresh-token [player]",
			what: "Spend the player's refresh token at AuthKit, keep the rotated one in the runtime file, print the access token (stdout holds only the token, so `> file` is safe). `player` defaults to `$SPELLKAVE_SIM_NAME`, then `sim1`; `SPELLKAVE_MACHINE_SEED_FILE` and `SPELLKAVE_MACHINE_RUNTIME_FILE` replace the default paths. A missing seed is installed with `scripts/sim/install-machine-seed.sh --player <name>`.",
		},
	],
	commandsNote:
		"Exit codes: `0` the access token is on stdout; `1` refused, one `authkit-refresh-token: <reason>` line on stderr. Operators run it through `scripts/sim/authkit-refresh-token.sh` (token cache, per-player lock).",
	verbOf: () => "authkit-refresh-token",
	design: ["src/identity/bin/authkit-refresh-token.ts", "src/identity/refresh-auth.ts", "src/identity/world-identity.ts"],
	suite: ["vitest.identity-behaviour.config.ts", "behaviour/identity/steps.ts", "behaviour/identity/support/fake-authkit.ts"],
	watched: ["packages/spellkave-player-mcp", "packages/spellkave-scenario-kit"],
});
