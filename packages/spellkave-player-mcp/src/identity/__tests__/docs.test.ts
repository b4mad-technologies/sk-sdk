// The identity guide and evidence must match the scoped suite, and each
// @code tag must resolve to the code behind that scenario.

import { resolve } from "node:path";
import { danglingCodeTags, guideDrift, loadDocsConfig } from "@spellkave/scenario-kit/docs";
import { expect, it } from "vitest";

const PKG = resolve(import.meta.dirname, "../../..");
const config = await loadDocsConfig(PKG, "identity");

// keep(K4): guide drift gate
it("identity docs were generated from the current .feature files", () => {
	expect(guideDrift(PKG, config)).toEqual([]);
});

// keep(K4): every scenario's code link names code that exists
it("every @code tag in the identity suite names an existing file and symbol", () => {
	expect(danglingCodeTags(PKG, config)).toEqual([]);
});
