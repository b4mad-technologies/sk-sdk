/** Executable source of truth for ADR-0125 D-2; checked by pnpm graph:check.
 * Lists reflect actual imports, including type-only and mock edges. Remove an
 * entry with its last import; new or stale edges fail. External packages are
 * checked against manifests; bindings is also shown as the protected seam.
 * TEST includes tests/testing/test/behaviour/fixtures and build/config tooling.
 * Tests may use their own package, production workspace dependencies (any entry
 * point), world-client/testing, behaviour, vitest and Node. Non-workspace imports remain
 * governed by manifest declarations; test-only workspace imports need exact
 * file + specifier exceptions below.
 * live-test-kit is allowed in live/ or *.live.test.ts / *.local-node.test.ts only.
 * Existing exceptions below name the exact file and import, and expire when
 * removed. Package-level test edges alone never grant an isolation exception.
 * No generated outputs, node_modules, or CLI runtime bundles are scanned.
 */
export const production = [
  "@spellkave/cli-plugin -> @spellkave/tool-contracts", // Roster-free operation contract and CLI adapter.
  "@spellkave/play-tools -> @spellkave/world-client",
  "@spellkave/play-tools -> @spellkave/tool-contracts",
  "@spellkave/play-tools -> @spellkave/world-model",
  "@spellkave/play-tools -> @spellkave/world-map",

  "@spellkave/cli -> @spellkave/cli-plugin",
  "@spellkave/cli -> @spellkave/world-client", // Profile/credential/path imports only; schema:check enforces the symbol allow-list.
  "@spellkave/cli -> @spellkave/host",
  "@spellkave/cli -> @spellkave/author-tools",
  "@spellkave/cli -> @spellkave/tool-contracts",
  "@spellkave/cli -> @spellkave/world-manifest", // Offline content and instance projections; live operations are session ports.
  "@spellkave/cli -> @spellkave/world-model",
  "@spellkave/cli -> @spellkave/world-map",
  "@spellkave/player-mcp -> @spellkave/agent-observability",
  "@spellkave/player-mcp -> @spellkave/world-client",
  "@spellkave/player-mcp -> @spellkave/host",
  "@spellkave/player-mcp -> @spellkave/tool-contracts",
  "@spellkave/player-mcp -> @spellkave/world-map",
  "@spellkave/world-client -> @spellkave/bindings",
  "@spellkave/world-client -> @spellkave/world-model",
  "@spellkave/host -> @spellkave/agent-observability",
  "@spellkave/host -> @spellkave/play-tools",
  "@spellkave/host -> @spellkave/world-client",
  "@spellkave/host -> @spellkave/author-tools",
  "@spellkave/host -> @spellkave/tool-contracts",
  "@spellkave/host -> @spellkave/world-manifest",
  "@spellkave/host -> @spellkave/world-model",
  "@spellkave/host -> @spellkave/world-map",
  "@spellkave/live-test-kit -> @spellkave/world-client",
  "@spellkave/author-tools -> @spellkave/agent-observability",
  "@spellkave/author-tools -> @spellkave/bindings", // Data files only, through src/bindings-data.ts; check-bindings-seam enforces it.
  "@spellkave/author-tools -> @spellkave/tool-contracts",
  "@spellkave/author-tools -> @spellkave/world-manifest",
  "@spellkave/author-tools -> @spellkave/world-model",
  "@spellkave/author-tools -> @spellkave/world-map",
  "@spellkave/tool-contracts -> @spellkave/world-model",
  "@spellkave/world-manifest -> @spellkave/world-model",
  "@spellkave/world-map -> @spellkave/world-model", // Pure geometry lives in the dependency-free leaf.
];

export const test = [
  "@spellkave/cli-plugin -> @spellkave/tool-contracts", // Operation adapter tests use its public contract.
  "@spellkave/play-tools -> @spellkave/world-client",
  "@spellkave/play-tools -> @spellkave/live-test-kit",
  "@spellkave/play-tools -> @spellkave/tool-contracts",
  "@spellkave/play-tools -> @spellkave/world-model",

  "@spellkave/cli -> @spellkave/scenario-kit",
  "@spellkave/cli -> @spellkave/cli-plugin",
  "@spellkave/cli -> @spellkave/world-client",
  "@spellkave/cli -> @spellkave/host",
  "@spellkave/cli -> @spellkave/live-test-kit",
  "@spellkave/cli -> @spellkave/author-tools",
  "@spellkave/cli -> @spellkave/tool-contracts",
  "@spellkave/cli -> @spellkave/world-manifest",
  "@spellkave/cli -> @spellkave/world-model",
  "@spellkave/cli -> @spellkave/world-map",
  "@spellkave/player-mcp -> @spellkave/agent-observability",
  "@spellkave/player-mcp -> @spellkave/scenario-kit",
  "@spellkave/player-mcp -> @spellkave/world-client",
  "@spellkave/player-mcp -> @spellkave/host",
  "@spellkave/player-mcp -> @spellkave/live-test-kit",
  "@spellkave/player-mcp -> @spellkave/author-tools",
  "@spellkave/player-mcp -> @spellkave/tool-contracts",
  "@spellkave/player-mcp -> @spellkave/world-manifest",
  "@spellkave/player-mcp -> @spellkave/world-map",
  "@spellkave/world-client -> @spellkave/bindings",
  "@spellkave/world-client -> @spellkave/world-model",
  "@spellkave/host -> @spellkave/agent-observability",
  "@spellkave/host -> @spellkave/play-tools",
  "@spellkave/host -> @spellkave/world-client",
  "@spellkave/host -> @spellkave/live-test-kit",
  "@spellkave/host -> @spellkave/author-tools",
  "@spellkave/host -> @spellkave/tool-contracts",
  "@spellkave/host -> @spellkave/world-manifest",
  "@spellkave/host -> @spellkave/world-map",
  "@spellkave/live-test-kit -> @spellkave/world-client",
  "@spellkave/author-tools -> @spellkave/world-client",
  "@spellkave/author-tools -> @spellkave/tool-contracts",
  "@spellkave/author-tools -> @spellkave/world-manifest",
  "@spellkave/tool-contracts -> @spellkave/world-model",
  "@spellkave/world-manifest -> @spellkave/world-client",
  "@spellkave/world-manifest -> @spellkave/live-test-kit",
  "@spellkave/world-manifest -> @spellkave/tool-contracts",
  "@spellkave/world-manifest -> @spellkave/world-model",
  "@spellkave/world-map -> @spellkave/scenario-kit",
];

export const productionDevExceptions = {};

// Declarations used without a JS/TS import. Each is exact and must remain
// unimported: adding an import or removing its declaration makes it stale.
export const manifestUsage = {
  '@spellkave/play-tools -> @types/node': 'Implicit Node ambient types for tsc and disabled local-node tests.',
  '@spellkave/player-mcp -> @spellkave/authoring-wasm': 'esbuild external in behaviour/support/setup.ts; resolved at run time from behaviour/.bin.',
  '@spellkave/player-mcp -> @spellkave/validate-wasm': 'esbuild external in behaviour/support/setup.ts; resolved at run time from behaviour/.bin.',
  '@spellkave/agent-observability -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/scenario-kit -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/cli -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/cli-plugin -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/player-mcp -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/world-client -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/host -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/live-test-kit -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/author-tools -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/world-manifest -> @types/node': 'Implicit Node ambient types for tsc.',
  '@spellkave/world-map -> @types/node': 'Implicit Node ambient types for tsc.',
  "@spellkave/scenario-kit -> tsx": "bin/behaviour-docs.js shebang and readme script.",
  "@spellkave/scenario-kit -> @vitest/runner": "Optional peer required by quickpickle; provisioned by suite hosts.",
  "@spellkave/scenario-kit -> allure-vitest": "src/vitest.ts reporter and setupFiles string paths.",
  "@spellkave/cli -> @vitest/runner": "@spellkave/scenario-kit / quickpickle peer provisioning.",
  "@spellkave/cli -> allure-js-commons": "@spellkave/scenario-kit peer provisioning.",
  "@spellkave/cli -> allure-vitest": "@spellkave/scenario-kit/vitest reporter/setupFiles resolution.",
  "@spellkave/cli -> quickpickle": "@spellkave/scenario-kit peer provisioning.",
  "@spellkave/player-mcp -> @types/pbf": "Implicit types for src/__tests__/{tiles,map-source}.test.ts pbf imports.",
  "@spellkave/player-mcp -> allure-vitest": "@spellkave/scenario-kit/vitest reporter/setupFiles resolution.",
  "@spellkave/host -> tsx": "map-project.ts passes --import tsx only to source-mode workers; packed workers use plain Node ESM.",
  "@spellkave/world-client -> tsx": "generate:kernel-contract scripts use the tsx CLI.",
  "@spellkave/tool-contracts -> tsx": "capture-contracts and check-compat scripts use the tsx CLI.",
  "@spellkave/world-manifest -> tsx": "check:doc-evidence uses the tsx CLI.",
  "@spellkave/world-map -> @types/geojson-vt": "Implicit types for src/tiles/encode.ts geojson-vt import.",
  "@spellkave/world-map -> allure-js-commons": "@spellkave/scenario-kit peer provisioning.",
  "@spellkave/world-map -> allure-vitest": "@spellkave/scenario-kit/vitest reporter/setupFiles resolution.",
  "@spellkave/world-map -> tsx": "bin/world-map.js and bin/world-osm.js shebangs; export/world-map scripts.",
  "@spellkave/world-map -> typescript": "build/dev/typecheck scripts invoke tsc.",
};

export const forbiddenReach = [
  { from: "@spellkave/play-tools", to: "@spellkave/host", kind: "production" },
  { from: "@spellkave/play-tools", to: "@spellkave/author-tools", kind: "production" },
  { from: "@spellkave/play-tools", to: "@spellkave/world-manifest", kind: "production" },

  { from: "@spellkave/world-map", to: "@spellkave/world-client", kind: "all" },
  {
    from: '@spellkave/author-tools', to: '@spellkave/world-client', kind: 'production',
  },
  {
    from: '*', to: '@spellkave/bindings', kind: 'all',
    // Other packages may reach bindings only through the SDK seam. author-tools
    // reads data files of the package (not generated code) through
    // src/bindings-data.ts; check-bindings-seam refuses every other import.
    exceptFrom: ['@spellkave/world-client', '@spellkave/author-tools'],
    via: ['@spellkave/world-client', '@spellkave/author-tools'],
  },
];

// Test-only workspace imports. Exact files/subpaths only; removed imports expire.
export const testImportExceptions = {
  "packages/spellkave-player-mcp/src/__tests__/parameterized-scenes.live.test.ts -> @spellkave/author-tools": "ScenePackage types the target-parameterized authoring fixture in this disabled live MCP test; retain compile-time contract checking without duplicating its shape.",
  "packages/spellkave-world-manifest/src/__tests__/portable-task-sources.test.ts -> @spellkave/tool-contracts": "PLAYER_TOOL_NAMES checks packaged public-help examples against the canonical PLAYER roster; copying the names would defeat this drift assertion.",
  "packages/spellkave-player-mcp/src/__tests__/parameterized-scenes.live.test.ts -> @spellkave/world-manifest/tooling": "renderSchemaManifest authors the target-parameterized live scene fixtures used to exercise MCP sessions.",
  "packages/spellkave-host/vitest.live.config.ts -> @spellkave/live-test-kit/lanes": "liveLaneTest selects live files and configures their step counter, reporter and hang watchdog.",
  "packages/spellkave-world-manifest/src/__tests__/doc-evidence-examples.test.ts -> @spellkave/world-client/node": "resolveSpacetimeConfigPathToken supplies the publisher credential for the gated live documentation anchors in this mixed offline/live file.",
  "packages/spellkave-world-manifest/src/__tests__/doc-evidence-examples.test.ts -> @spellkave/live-test-kit": "The gated live documentation anchors stage manifests, bind actors and observe scene state; offline anchors stay in this file for the evidence ledger.",
  "packages/spellkave-world-manifest/src/test/live/owner-describe-get.live.test.ts -> @spellkave/world-client": "READER_SCOPED_TABLES subscribes the hero observer before comparing publisher get/describe results against the hero's view.",
  "packages/spellkave-world-manifest/src/test/live/owner-describe-get.live.test.ts -> @spellkave/world-client/readers": "readCurrentScene compares reader-visible containment and location with the publisher owner-reader results.",
  "packages/spellkave-world-manifest/src/test/live/owner-describe-get.live.test.ts -> @spellkave/world-client/snapshot": "SnapshotDb types the hero's live view cache passed to readCurrentScene; this is a live observation, not an offline fixture.",
  "packages/spellkave-world-manifest/src/test/live/seed.ts -> @spellkave/world-client/node": "resolveSpacetimeConfigPathToken supplies the publisher credential for the package's live database seed.",
  "packages/spellkave-world-manifest/src/test/live/support.ts -> @spellkave/world-client": "connect opens caller-view sessions and createPublisherSqlReader refreshes detached publisher snapshots for owner-reader assertions; SpellkaveSession types the session helpers.",
  "packages/spellkave-world-manifest/src/test/live/support.ts -> @spellkave/world-client/node": "resolveSpacetimeConfigPathToken builds the authenticated live world reference used by the owner-reader helpers.",
};
