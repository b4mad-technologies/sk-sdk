# Spellkave SDK docs

Use the Spellkave SDK to connect to a world, build a player or NPC client, write world content, or build tools.

## Start here

- [Get started](get-started.md) connects a client and attempts one move.
- [Concepts](concepts.md) introduces the terms used in the guides.
- [Versions](versions.md) explains how the SDK, bindings, and world fit together.
- [Migration](reference/migration.md) lists changed import paths and tool contracts.

## Build a player or NPC client

- [Roles and access](guides/player-and-npc/persona-routes.md) explains the access each task needs.
- [TypeScript SDK](guides/player-and-npc/typescript-sdk.md) covers world reads and actions.
- [Player tools](guides/player-and-npc/README.md) explains how to call the player tool set.
- [Player loop](guides/player-and-npc/player-loop.md) shows how to observe, act, and handle a refusal.

## Write worlds

- [Authoring quick start](../packages/spellkave-world-author/docs/README.md) walks through a first authoring task.
- [Authoring corpus](../packages/spellkave-world-author/docs/index.md) lists guides, examples, and troubleshooting.
- [Write your first verb](../packages/spellkave-world-author/docs/getting-started-with-verbs.md) walks through an action you can add to a world.
- [World author library](guides/write-worlds/world-author.md) covers bundles and manifest rows.
- [DM oversight example](../packages/spellkave-world-author/docs/examples/dm-oversight.md) walks through an oversight grant.

## Build tools

- [Authoring tools](guides/build-tools/authoring-tools.md) shows how tools accept world content.
- [Node adapters](guides/build-tools/node-adapters.md) lists the ports available to Node hosts.
- [World maps](guides/build-tools/world-map.md) covers map export and rendering.

## Run and test

- [CLI workflows](guides/run-and-test/cli-workflows.md) shows how to use the installed CLI.
- [CLI commands](guides/run-and-test/cli.md) covers invocation and configuration.
- [Seed a world](guides/run-and-test/seed.md) loads world content into a running world.
- [Test helpers](guides/run-and-test/test-lab.md) sets up tests against a world.
- [NPC memory diagnosis](guides/run-and-test/npc-memory.md) explains how to read host memory samples.

## Reference (generated)

- [SDK reference index](reference/index.md) lists the npm packages and their entry points.
- [Package map](reference/packages.md) shows what the packages depend on.
- [Contract field sources](reference/contract-fields.md) traces fields back to their definitions.
- [Contract schemas](reference/contracts.md) links tool parameters, tool result rows, world events, and action results.
- [Player and DM tools](reference/player-tools.md) lists tools by role and links their parameter schemas.
- [Terms](reference/terms.md) shows where contract fields come from and where they are used.
- [Bindings versions](reference/bindings.md) shows declared and resolved bindings versions.
- [Migration](reference/migration.md) lists changed import paths and tool contracts.
- [Authority surface matrix](../packages/spellkave-tool-authoring/docs/authority-surface-matrix.md) lists the capabilities and ports that authoring tools use.

## Maintainers

- [Repository README](../README.md) shows how to build and test the SDK.
- [Decision records](../adr/README.md) explain past design choices.
- [Repository provenance](../PROVENANCE.md) records where the code came from.
- [Behaviour test tooling](../packages/spellkave-behaviour/README.md)
- [Door behaviour guide](../packages/spellkave-cli/docs/doors-guide.md)
- [Door behaviour report](../packages/spellkave-cli/docs/doors-scenarios.md)
- [Gateway behaviour guide](../packages/spellkave-mcp/docs/guide.md)
- [Gateway behaviour report](../packages/spellkave-mcp/docs/scenarios.md)
- [Gateway identity behaviour guide](../packages/spellkave-mcp/docs/identity-guide.md)
- [Gateway identity behaviour report](../packages/spellkave-mcp/docs/identity-scenarios.md)
- [Installed CLI evidence](maintainers/installed-cli-evidence.md)
- [Player-scoped map design](maintainers/player-scoped-map-view.md)
- [Gateway behaviour litmus](../packages/spellkave-mcp/behaviour/litmus.md)
- [Gateway identity litmus](../packages/spellkave-mcp/behaviour/identity/litmus.md)
- [Gateway font assets](../packages/spellkave-mcp/static/fonts/README.md)
- [SDK test fixtures](../packages/spellkave-sdk/src/__tests__/fixtures/README.md)
