---
title: "Hosted world roles and environments"
summary: "Distinguish test and production, verify your world owner, and separate publisher, developer, player and observer access."
kind: guide
tags: [first-life, author, DM, player, hosted, world, owner, publisher, developer, operator, WorkOS, roles, test, production, environments, profiles, public-readers]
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

## Request a test world

Sign in with the environment's world login. Use `sk world list --hosted` for the
hosted inventory and `sk world show <name>` to check the immutable identity.
On test, pass `--api-url https://api-test.spellkave.com` on each API call
or set `api_url` in the profile's `[login]` table. Ask the operator for the
active server version. A developer can request a world for their own subject
with `sk world create --owner <user-id> --server-version <vX.Y.Z>`.
Keep the request ID for retries. Check an incomplete result with the operator
before proceeding. Save the returned database with `sk world add <identity>`
and check `sk world list` for a reachable owner before loading content.

The separate local `spellkave-management-mcp` stdio server offers
`spellkave_world_create`. It sends the same API request as `sk world create`
and takes its arguments as JSON fields: the owner, the server version and
the API origin, and a name, a request ID or both. The API origin is
required and has no default: the caller must name the test API or the
production API, and no other origin is accepted. The call is refused when
it has neither a request ID nor a name, because a repeated call could then
create a second world. When a reply is lost, the answer names the request
ID that was sent. Repeat the call with that request ID and leave every
other field unchanged: the API then replays the first result. The same
request ID with changed fields is refused with HTTP 409. The tool uses the default login unless the host
sets `SPELLKAVE_MANAGEMENT_PROFILE`. Player tools have no such authority.
In TypeScript, import `managementOperations` and `createNodeWorldServices`
from `@spellkave/host/node`, call
`managementOperations(createNodeWorldServices(ctx.host))` and run its
`create` operation with those fields and an operation context. No world
connection is needed to request one.

## First Life: author, DM and player

The Pool, the Cell and `first_cell/feed` are content from
[First Life: the first meal](https://sdk.docs.spellkave.com/docs/guides/run-and-test/first-meal).
The SDK carries those authored identifiers without defining their game rules.
An author drafts the world, a DM controls the running scene within granted
powers, and a player asks their Cell to take an authored action.

These six **offline examples** use separate, narrowly granted caller bindings:
the author presence has `frontier.apply_manifest`, the DM presence has
`frontier.pace_time`, and the player's primary character has the authored
`first_cell/feed` capability. These are simulated grants for explaining SDK
boundaries, not an inventory of the public world's accounts or a grant of
access to it. An owner may hold several capabilities; choosing a perspective
alone adds none. Inspect the actual caller's tools and grants before acting.

Each row names the tool and its JSON arguments, as used in an MCP `tools/call`
request or a native session invocation. The host chooses the available tools
from current capabilities and ports, then rechecks authority when called.
AUTHOR, DM and PLAYER menu presets describe typical use; they do not authorize
an operation. Capability-only tools such as `spellkave_pace_time` are offered
by eligible caller sessions rather than the default CLI tool menu.

| Role | Outcome | Tool | Arguments | First Life example |
| --- | --- | --- | --- | --- |
| author | Allowed | `spellkave_define_resource` | `{"bundle":"first_cell","id":"energy","min_value":0,"max_value":1}` | Draft the Cell's energy definition in session scratch. This does not apply or reset live energy. |
| author | Refused | `spellkave_pace_time` | `{"op":"step","ticks":1}` | Authoring authority alone cannot step the Pool's clock. |
| DM | Allowed | `spellkave_pace_time` | `{"op":"step","ticks":1}` | A presence granted pacing authority asks the world to advance one tick. |
| DM | Refused | `spellkave_define_resource` | `{"bundle":"first_cell","id":"energy","min_value":0,"max_value":1}` | Pacing authority alone cannot rewrite the Cell's energy definition. |
| player | Allowed | `spellkave_manipulate` | `{"target_ref":"entity:107","action_id":"first_cell/feed"}` | The Cell asks to Feed Self using the authored action. |
| player | Refused | `spellkave_define_resource` | `{"bundle":"first_cell","id":"energy","min_value":0,"max_value":1}` | The player cannot replace the energy rule instead of taking an authored action. |

`entity:107` is a synthetic body reference. In your own world, discover the
Cell's current body and action from its seat and manipulation context. The
world decides whether Feed Self is legal now; an offered tool is no promise
that the action will succeed. The first-meal chapter explains the authored
energy limit and the refusal of another meal when the Cell is full.

Unit tests execute these six argument sets through the real caller-session
operation binders and daemon dispatcher, with simulated roles and world
effects. The allowed author case writes only in-memory scratch. The DM and
player cases verify requests to mocked world ports. Refused tools stay outside
the caller's roster and fail before scratch or world effects. This proves SDK
admission and forwarding, not live server permissions or the game's energy
rule. It changes no production state. Keep shared First Life read-only while
using this guide; rehearse writes only in a world you own and are authorized
to change.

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
