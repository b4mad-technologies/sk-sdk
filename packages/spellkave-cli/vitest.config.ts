// The unit tests of `sk` (`pnpm test`) run offline.
// End-to-end tests run outside sk-sdk.
// The live-delta journal is off here: suites that drive `sk --live
// apply_manifest_delta` through a fake connector would otherwise write real
// files under .local/live-deltas/. live.test.ts turns it on in a temp dir.
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		env: {
			SPELLKAVE_LIVE_DELTA_JOURNAL: "0",
		},
	},
});
