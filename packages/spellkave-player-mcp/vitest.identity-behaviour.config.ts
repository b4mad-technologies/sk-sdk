// Behaviour suite: behaviour/identity/*.feature drive the real authkit-refresh-token
// binary against a fake HTTPS AuthKit, each scenario in its own temp HOME.
// Needs the openssl CLI and the repository's tsx. The suite uses a local fake issuer.
// `pnpm guide:identity` writes docs/identity-guide.md and docs/identity-scenarios.md.
import { behaviourConfig } from "@spellkave/scenario-kit/vitest";
import { defineConfig } from "vitest/config";

export default defineConfig(
	behaviourConfig({
		steps: ["behaviour/identity/steps.ts"],
		globalSetup: ["behaviour/identity/support/setup.ts"],
		scope: "identity",
		parallel: true,
	}),
);
