---
title: "Spellkave SDK docs"
summary: "Find SDK walkthroughs, task guides and generated API references."
kind: overview
audience: [developer]
quality: unverified
tags: [sdk]
---

# Spellkave SDK docs

Start with a walk-through, then pick the guides for your task. The reference
is generated from the source and ordered by package.

## Start here

- Start here: [Your first world](guides/run-and-test/first-world.md) walks through profiles, authoring, play and saving content.
- [First Life: the first meal](guides/run-and-test/first-meal.md) separates author, player and observer paths for a cell that feeds once and refuses a second meal.
- [First Life: Currents](guides/run-and-test/currents.md) opens paths to Warm Vent and Shaded Shallow, and refuses an edge from the wrong place.
- [First Life: Food particles](guides/run-and-test/food-particles.md) gives the cell nearby food to absorb and a larger reserve.
- [First Life: Sensing](guides/run-and-test/sensing.md) smells food one current away and distinguishes memory from the current scene.
- [First Life: Shelter](guides/run-and-test/harm-and-shelter.md) adds injury, stun, recovery and a membrane.
- [Open a world and move](sdk/get-started.md) uses an authenticated session binding.
- [Pi tool adapter](../packages/spellkave-host/src/pi-tools/README.md) exposes caller-scoped author/player tools in an isolated agent session.
- [Start a player or DM in pi](guides/run-and-test/pi-roles.md) gives plain pi and headed vega launch commands using normal sk profiles.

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
