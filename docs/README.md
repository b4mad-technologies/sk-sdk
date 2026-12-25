---
title: "Spellkave SDK docs"
summary: "Find SDK walkthroughs, task guides and generated API references."
kind: overview
audience: [developer]
quality: unverified
tags: [sdk]
---

# Spellkave SDK docs

## First Life tutorial

Start here to build and play one world with `sk`. Follow the same cell through each chapter.

- [0. Get your world](guides/run-and-test/first-life.md) sets up the author and player.
- [1. The first meal](guides/run-and-test/first-meal.md) gives the cell energy.
- [2. Currents](guides/run-and-test/currents.md) connects the Pool to its neighbours.
- [3. Food is a thing](guides/run-and-test/food-particles.md) gives the cell a reason to swim.
- [4. Sensing](guides/run-and-test/sensing.md) lets the Cell smell food one current away.
- [5. Harm and shelter](guides/run-and-test/harm-and-shelter.md) adds heat, recovery and a protective membrane.

## More ways to play

- [DM and player agents](guides/run-and-test/first-world.md) runs a separate workshop with pi.
- [Open a world and move](sdk/get-started.md) uses an authenticated session binding.
- [Pi tool adapter](../packages/spellkave-host/src/pi-tools/README.md) exposes caller-scoped author/player tools in an isolated agent session.
- [Player and DM agents in pi](guides/run-and-test/pi-roles.md) gives plain pi and headed vega launch commands using normal sk profiles.

## Guides

- [SDK](sdk/README.md) helps developers build TypeScript clients and NPC hosts.
- [CLI](cli/README.md) helps authors and players work from a terminal with `sk`.
- [CLI plugins](cli-plugin/index.md) explains shared SDK dependencies and compatibility for external plugins.
- [MCP server](mcp/README.md) helps client developers integrate with the player gateway over Model Context Protocol.
- [World authoring](authoring/README.md) helps authors and tool developers create, validate, and visualize world content.

## Concepts

- [Concepts](concepts.md) explains world targets, credentials, seats, bodies and actions.
- [Observer visibility](../packages/spellkave-author-tools/docs/reading-a-world.md) explains admission, scoped sight, coverage and action limits.
- [Roles and access](guides/player-and-npc/persona-routes.md) explains which role reaches which tools.
- [World compatibility](sdk/versions.md) points to binding evidence and operator prerequisites.

## Reference (generated)

- [SDK reference index](reference/index.md) lists the npm packages and their entry points.
- [Package map](reference/packages.md) shows what the packages depend on.
- [Contract field sources](reference/contract-fields.md) traces fields back to their definitions.
- [Contract schemas](reference/contracts.md) links tool parameters, tool result rows, world events, and action results.
- [Player and DM tools](reference/player-tools.md) lists tools by role and links their parameter schemas.
- [What the model sees](reference/model-view/index.md) shows each tool's description, field descriptions and prompt text verbatim, with sizes.
- [Terms](reference/terms.md) shows where contract fields come from and where they are used.
- [Bindings versions](reference/bindings.md) shows declared and resolved bindings versions.
- [Migration](reference/migration.md) lists changed import paths and tool contracts.
- [Changelog](../CHANGELOG.md) lists API changes of the published packages, function by function.
- [Authority surface matrix](../packages/spellkave-author-tools/docs/authority-surface-matrix.md) lists the capabilities and ports that authoring tools use.

## Maintainers

- [Agent instructions](../AGENTS.md) covers checkout setup, CLI discovery, local worlds, configuration, and commit trailers.
- [Maintainers](maintainers/README.md) links to build instructions, decision records, and behaviour evidence.
- [Operations and plugins](../packages/spellkave-cli-plugin/docs/operations.md)

- [Documentation status](../status.md) reports build, release and page inventory facts.
