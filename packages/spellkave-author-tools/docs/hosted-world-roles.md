---
title: "Hosted world roles and environments"
summary: "Distinguish test and production, verify your world owner, and separate publisher, developer, player and observer access."
kind: guide
tags: [hosted, world, owner, publisher, developer, operator, WorkOS, roles, test, production, environments, profiles, public-readers]
audience: [author, developer]
supported_surfaces: [cli, local-mcp, hosted-mcp, web]
---

# Hosted world roles and environments

A world is a database on a particular server. Two servers can have a
database with the same name. Start every handoff with the environment,
server URL, database name and expected account. Keep separate profiles
for test and production and for different accounts.

## Who can do what?

- The platform operator provisions worlds, manages quotas and module
  upgrades, sets trusted identity providers and assigns the world owner.
  Database deletion stays with the platform.
- The publisher is the technical SpacetimeDB identity that publishes the
  databases for a target. It is separate from WorkOS membership roles.
  Reuse one platform publisher within each environment. Keep it out of
  developer profiles, game clients and browser builds.
- A developer is a WorkOS organization member eligible to receive a world
  subject to quota. Ask the operator to provision one and assign its owner.
  Developer membership alone gives no administrative rights to other worlds.
- The assigned owner signs in with the specified account and can administer
  that world, including content, game rules, seats and local role mappings.
  An in-place reset discards game state. Never use reset to diagnose access.
  Changing the owner or replacing the server module requires the operator.
- The world defines what an author, game master, player or NPC may do.
  An anonymous observer can read only the views the world explicitly
  publishes. An observation role alone does not publish an endpoint.
  The operator currently enables the public reader configuration.

## Verify the destination

Use `sk world list` to inspect your configured worlds and `sk config view`
to check the destination of a live operation. Compare the selected URL and
database with the handoff. Verify the signed-in account and check the owner
role and `world_admin=true` before authoring. Stop on a mismatch. A loopback
connection proves only that local path, even if it leads to a hosted server.

For example, with separate owner and player profiles, run each check.

```sh
sk world list
sk --profile owner-world config view
sk --profile player-world config view
```

Check the same server and database in both profiles. The assigned owner
should have world administration. A player with no owner assignment or
operator identity should not. Automated tests run these profile checks
with simulated identity and world responses. They do not test a live deployment.

A local profile list covers configured connections. An operator's publisher
inventory covers databases owned by that publisher. A failed inventory
leaves the result unknown. Neither list establishes every database on a
server. A successful ping establishes reachability only.

For public access, verify the approved origin and database from a fresh
client. Use [Reading a running world](./reading-a-world.md) to discover
reader IDs and inspect their scope. For tools that act on behalf of a role,
see [the hosted authoring workflow](./hosted-authoring-workflow.md).

## Find this guide from a tool

Run `sk docs hosted-world-roles --full`. In an MCP client offering
`spellkave_docs`, send `{"doc":"hosted-world-roles","full":true}`.
In TypeScript, import `getAuthoringDoc` from `@spellkave/author-tools`
and call `getAuthoringDoc("hosted-world-roles")`.
