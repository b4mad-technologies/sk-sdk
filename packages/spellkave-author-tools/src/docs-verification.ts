// Evidence for prose without a packaged TOML payload. Mere source parity,
// link checks and search assertions do not execute a page's examples.
export const TEST_BACKED_DOCS: Record<string, string> = {
	"empty-player-scene": "spellkave-cli/src/__tests__/empty-player-scene.test.ts",
	"first-place": "spellkave-author-tools/src/__tests__/first-place.test.ts",
	"first-world": "spellkave-cli/src/__tests__/tutorial-check.test.ts",
	"personas/access": "spellkave-author-tools/src/__tests__/portable-task-sources.test.ts",
	"player/workflows": "spellkave-author-tools/src/__tests__/portable-task-sources.test.ts",
	"rule-bench": "spellkave-world-manifest/src/__tests__/evaluate.test.ts",
	"interaction-dsl-and-world-authoring": "spellkave-world-manifest/src/__tests__/doc-evidence-interaction-dsl-snippets.test.ts",
	"patterns/container-with-loot": "spellkave-world-manifest/src/__tests__/doc-evidence-interaction-dsl-snippets.test.ts",
	"patterns/consumable-inventory-consume": "spellkave-world-manifest/src/__tests__/doc-evidence-interaction-dsl-snippets.test.ts",
	"patterns/cross-party-capability-gate": "spellkave-author-tools/src/__tests__/modifier-target.test.ts",
	"patterns/equip-gated-modifier": "spellkave-author-tools/src/__tests__/modifier-target.test.ts",
	"fixture-correctness": "spellkave-author-tools/src/__tests__/doc-contract-fixture-correctness.test.ts",
	"getting-started-with-verbs": "spellkave-author-tools/src/__tests__/doc-contract.test.ts",
	"behavior-composition": "spellkave-world-manifest/src/__tests__/doc-evidence-sweep.test.ts",
	"metadata-attachments": "spellkave-world-manifest/src/__tests__/doc-evidence-seed.test.ts",
	"spell-authoring-best-practices": "spellkave-world-manifest/src/__tests__/doc-evidence-sweep.test.ts",
	"actor-identity-bindings": "spellkave-author-tools/src/__tests__/doc-contract-onramp-static.test.ts",
	"has-item-dead-in-manipulate": "spellkave-author-tools/src/__tests__/doc-contract-onramp-static.test.ts",
	"condition-capability-grant-and-suppression": "spellkave-author-tools/src/__tests__/doc-contract-onramp-static.test.ts",
};

