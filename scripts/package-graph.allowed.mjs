/** Executable source of truth for ADR-0125 D-2; checked by pnpm graph:check.
 * Lists reflect actual imports, including type-only and mock edges. Remove an
 * entry with its last import; new or stale edges fail. External packages are
 * checked against manifests; bindings is also shown as the protected seam.
 * TEST includes tests/testing/test/behaviour/fixtures and build/config tooling.
 * Live support files without a test path remain PRODUCTION, deliberately.
 * No generated outputs, node_modules, or CLI runtime bundles are scanned.
 */
export const production = [
  "@spellkave/cli -> @spellkave/cli-plugin",
  "@spellkave/cli -> @spellkave/sdk", // R2c (.63.33): route world access through session.
  "@spellkave/cli -> @spellkave/session",
  "@spellkave/cli -> @spellkave/tool-authoring",
  "@spellkave/cli -> @spellkave/tool-contracts",
  "@spellkave/cli -> @spellkave/world-author", // R2c (.63.33): manifest apply belongs behind session.
  "@spellkave/cli -> @spellkave/world-events",
  "@spellkave/cli -> @spellkave/world-map",
  "@spellkave/player-mcp -> @spellkave/agent-observability",
  "@spellkave/player-mcp -> @spellkave/sdk",
  "@spellkave/player-mcp -> @spellkave/session",
  "@spellkave/player-mcp -> @spellkave/tool-contracts",
  "@spellkave/player-mcp -> @spellkave/world-map",
  "@spellkave/sdk -> @spellkave/agent-observability", // R2a (.63.31): move OTLP sink ownership.
  "@spellkave/sdk -> @spellkave/bindings",
  "@spellkave/sdk -> @spellkave/world-events",
  "@spellkave/session -> @spellkave/agent-observability",
  "@spellkave/session -> @spellkave/sdk",
  "@spellkave/session -> @spellkave/test-lab", // R2d (.63.34): live helpers currently sit in production paths.
  "@spellkave/session -> @spellkave/tool-authoring",
  "@spellkave/session -> @spellkave/tool-contracts",
  "@spellkave/session -> @spellkave/world-author",
  "@spellkave/session -> @spellkave/world-events",
  "@spellkave/session -> @spellkave/world-map",
  "@spellkave/test-lab -> @spellkave/sdk",
  "@spellkave/tool-authoring -> @spellkave/agent-observability",
  "@spellkave/tool-authoring -> @spellkave/tool-contracts",
  "@spellkave/tool-authoring -> @spellkave/world-author",
  "@spellkave/tool-authoring -> @spellkave/world-events",
  "@spellkave/tool-authoring -> @spellkave/world-map",
  "@spellkave/tool-contracts -> @spellkave/world-events",
  "@spellkave/world-author -> @spellkave/world-events",
  "@spellkave/world-map -> @spellkave/sdk", // R2a (.63.31): move pure geometry out of the SDK.
];

export const test = [
  "@spellkave/cli -> @spellkave/behaviour",
  "@spellkave/cli -> @spellkave/cli-plugin",
  "@spellkave/cli -> @spellkave/sdk",
  "@spellkave/cli -> @spellkave/session",
  "@spellkave/cli -> @spellkave/test-lab",
  "@spellkave/cli -> @spellkave/tool-authoring",
  "@spellkave/cli -> @spellkave/tool-contracts",
  "@spellkave/cli -> @spellkave/world-author",
  "@spellkave/cli -> @spellkave/world-events",
  "@spellkave/cli -> @spellkave/world-map",
  "@spellkave/player-mcp -> @spellkave/agent-observability",
  "@spellkave/player-mcp -> @spellkave/behaviour",
  "@spellkave/player-mcp -> @spellkave/sdk",
  "@spellkave/player-mcp -> @spellkave/session",
  "@spellkave/player-mcp -> @spellkave/test-lab",
  "@spellkave/player-mcp -> @spellkave/tool-authoring",
  "@spellkave/player-mcp -> @spellkave/tool-contracts",
  "@spellkave/player-mcp -> @spellkave/world-author", // R2d (.63.34): isolate package tests through own surface / sdk/testing.
  "@spellkave/player-mcp -> @spellkave/world-map",
  "@spellkave/sdk -> @spellkave/agent-observability",
  "@spellkave/sdk -> @spellkave/bindings",
  "@spellkave/sdk -> @spellkave/world-events",
  "@spellkave/session -> @spellkave/agent-observability",
  "@spellkave/session -> @spellkave/sdk",
  "@spellkave/session -> @spellkave/test-lab",
  "@spellkave/session -> @spellkave/tool-authoring",
  "@spellkave/session -> @spellkave/tool-contracts",
  "@spellkave/session -> @spellkave/world-author",
  "@spellkave/session -> @spellkave/world-events",
  "@spellkave/session -> @spellkave/world-map",
  "@spellkave/test-lab -> @spellkave/sdk",
  "@spellkave/tool-authoring -> @spellkave/sdk",
  "@spellkave/tool-authoring -> @spellkave/tool-contracts", // R2d (.63.34): isolate package tests through own surface / sdk/testing.
  "@spellkave/tool-authoring -> @spellkave/world-author", // R2d (.63.34): isolate package tests through own surface / sdk/testing.
  "@spellkave/tool-contracts -> @spellkave/world-events",
  "@spellkave/world-author -> @spellkave/sdk",
  "@spellkave/world-author -> @spellkave/test-lab", // R2d (.63.34): isolate package tests through own surface / sdk/testing.
  "@spellkave/world-author -> @spellkave/tool-contracts", // R2d (.63.34): portable task docs test checks PLAYER roster.
  "@spellkave/world-author -> @spellkave/world-events",
  "@spellkave/world-map -> @spellkave/behaviour",
];

// Exact grandfathered live helpers, all removed by sk-jay0.7.405.63.34.
// These files are excluded from published session tarballs, not from this check.
export const productionDevExceptions = {
  'packages/spellkave-session/src/live/discovery-closure-walk.ts -> vitest': 'sk-jay0.7.405.63.34',
  'packages/spellkave-session/src/live/kernel-convergence-support.ts -> @spellkave/test-lab': 'sk-jay0.7.405.63.34',
  'packages/spellkave-session/src/live/seed.ts -> @spellkave/test-lab': 'sk-jay0.7.405.63.34',
  'packages/spellkave-session/src/live/support.ts -> @spellkave/test-lab': 'sk-jay0.7.405.63.34',
};

// Declarations used without a JS/TS import. Each is exact and must remain
// unimported: adding an import or removing its declaration makes it stale.
export const manifestUsage = {
  '@spellkave/player-mcp -> @spellkave/authoring-wasm': 'esbuild external in behaviour/support/setup.ts; resolved at run time from behaviour/.bin.',
  '@spellkave/player-mcp -> @spellkave/validate-wasm': 'esbuild external in behaviour/support/setup.ts; resolved at run time from behaviour/.bin.',
  '@spellkave/agent-observability -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/behaviour -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/cli -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/cli-plugin -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/player-mcp -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/sdk -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/session -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/test-lab -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/tool-authoring -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/world-author -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/world-map -> @types/node': 'Implicit Node ambient types for tsc.',
  "@spellkave/behaviour -> tsx": "bin/behaviour-docs.js shebang and readme script.",
  "@spellkave/behaviour -> @vitest/runner": "Optional peer required by quickpickle; provisioned by suite hosts.",
  "@spellkave/behaviour -> allure-vitest": "src/vitest.ts reporter and setupFiles string paths.",
  "@spellkave/cli -> @vitest/runner": "@spellkave/behaviour / quickpickle peer provisioning.",
  "@spellkave/cli -> allure-js-commons": "@spellkave/behaviour peer provisioning.",
  "@spellkave/cli -> allure-vitest": "@spellkave/behaviour/vitest reporter/setupFiles resolution.",
  "@spellkave/cli -> quickpickle": "@spellkave/behaviour peer provisioning.",
  "@spellkave/player-mcp -> @types/pbf": "Implicit types for src/__tests__/{tiles,map-source}.test.ts pbf imports.",
  "@spellkave/player-mcp -> allure-vitest": "@spellkave/behaviour/vitest reporter/setupFiles resolution.",
  "@spellkave/sdk -> tsx": "generate:kernel-contract scripts use the tsx CLI.",
  "@spellkave/tool-contracts -> tsx": "capture-contracts and check-compat scripts use the tsx CLI.",
  "@spellkave/world-author -> tsx": "check:doc-evidence uses the tsx CLI.",
  "@spellkave/world-map -> @types/geojson-vt": "Implicit types for src/tiles/encode.ts geojson-vt import.",
  "@spellkave/world-map -> allure-js-commons": "@spellkave/behaviour peer provisioning.",
  "@spellkave/world-map -> allure-vitest": "@spellkave/behaviour/vitest reporter/setupFiles resolution.",
  "@spellkave/world-map -> tsx": "bin/world-map.js and bin/world-osm.js shebangs; export/world-map scripts.",
  "@spellkave/world-map -> typescript": "build/dev/typecheck scripts invoke tsc.",
};

export const forbiddenReach = [
  {
    from: '@spellkave/tool-authoring', to: '@spellkave/sdk', kind: 'production',
    // R2a (.63.31): the only current route, through world-map geometry.
    exceptEdges: ['production: @spellkave/world-map -> @spellkave/sdk'],
  },
  {
    from: '*', to: '@spellkave/bindings', kind: 'all',
    // Other packages may reach bindings only through the SDK seam.
    exceptFrom: ['@spellkave/sdk'], via: ['@spellkave/sdk'],
  },
];
