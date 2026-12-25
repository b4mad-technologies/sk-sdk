---
title: "Changelog"
summary: "Published SDK package API changes and compatibility records."
kind: changelog
audience: [developer]
quality: unverified
tags: [releases]
---

# Changelog

API changes of the published `@spellkave/*` packages. Tool contract changes
are recorded by `check-compat` (see
[contract compatibility](docs/maintainers/contract-compatibility.md)).

## Unreleased

- The 'Source edited' list of a docs page now follows the same rule as its
  'Source updated' date: Git's per-path history with merge simplification.
  A side-branch commit whose text a merge did not keep is no longer listed,
  so a page no longer shows an edit newer than its own date. One function,
  `sourceCommits` in `scripts/lib/docs-source-date.mjs`, names the commits;
  the docs-theme evidence inventory rebuilds the same set from its batch read
  without one Git call per page. No published page date changes; on the SDK
  site 25 lists lose side-branch commits. A shallow clone keeps the earlier
  list only at depth 1.
- `sk --profile <name> config view` shows the profile's `url`, `db` and
  `profile` even when its credential cannot be read; it then reports
  `credential: "unavailable"` and the reason in `credential_error`. Before, an
  unreadable credential gave `url` and `db` as `null`, which looked as if
  `--profile` was ignored. `error` stays set with the same text, and only
  url and db are new; test `credential == "unavailable"` for the new way.
- The live delta journal moved out of the working directory. Every
  `sk --live apply_manifest_delta` used to write `.local/live-deltas/` in the
  cwd, where `git add -A` could commit private world detail. It now writes
  `<state>/live-deltas/<host>_<db>/` in the Spellkave state directory
  (`${XDG_STATE_HOME:-~/.local/state}/spellkave`, or `$SPELLKAVE_HOME/state`),
  with 0700 directories and 0600 files. Journals written by older versions
  keep their place; move them by hand if you want one history. When a run
  appends to an existing journal, it narrows that `journal.jsonl` to 0600 and
  sk's own folder to 0700; files it does not touch keep their mode. Set
  `SPELLKAVE_LIVE_DELTA_JOURNAL_DIR=.local/live-deltas` to keep the old place.

## 0.10.0 — 2026-12-25

### Breaking: the client of the retired private test pilot is removed

`WorldManagementServices.requestWorld`, `createWorldOperations(...).create`
and the `{"target":"test"}` form of `spellkave_world_create` are gone.
The `create` operation of `managementOperations(services)` and the
management MCP tool now send the World API request of `sk world create` and need the full
`WorldManagementServices`. They take `owner`, `server_version` and
`api_url`, and `name`, `request_id` or both. `api_url` is required and
must be the test or the production API origin: there is no default, so a
caller can reach production only by naming it. A call with neither
`request_id` nor `name` is refused. When a reply is lost, the MCP tool
answers with the request ID that was sent, and a repeat with that
`request_id` and unchanged other fields replays the first result. See [Request a test world](packages/spellkave-author-tools/docs/hosted-world-roles.md#request-a-test-world).

To migrate, replace a `requestWorld` call, a `createWorldOperations(...).create`
run or `spellkave_world_create` with `{"target":"test"}` by one of these:

- the shell command `sk world create <name> --owner <user-id>
  --server-version <vX.Y.Z> --api-url https://api-test.spellkave.com`;
- the management MCP tool with the same fields;
- in code, `run` on the `create` operation. It is an operation object, not a
  function:

```ts
import { managementOperations } from "@spellkave/host/node";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";

const { create } = managementOperations(services);
const outcome = await create.run(
	{ owner: "user_abc", server_version: "v1.2.3", api_url: "https://api-test.spellkave.com", name: "dev-abc-1" },
	{ host: createNodeOperationHost(process.env, process.cwd()), signal: new AbortController().signal, config: {} },
);
```

The name must be a valid world name such as `dev-abc-1`. To repeat a request whose
reply was lost, pass the same `request_id` again.

The plugin contract remains at version 1. Plugins whose SDK peer range ends
at `<0.10.0` need a compatible release before upgrading the host; the released
`@spellkave/world-node` 4.6.3 and `@spellkave/ops` 0.15.9 and 0.15.10 accept
0.10.0. See
the [plugin dependency contract](docs/cli-plugin/index.md#dependency-contract).

### Changes

- `sk docs agents` serves the guide to player and DM agents in pi, so
  `sk docs --query "agent player"` finds it.
- `sk player create` (and `sk config create-player`) prints `body_id`, the
  body's entity id that PLAYER commands take with `--actor`, next to
  `actor_id`. `PlayerLookup` from `@spellkave/host/node` takes an optional
  `bodyId`; a lookup without it leaves `body_id` out.
- `sk agent <role> --headless` takes `--max-seconds <n>`, `--max-turns <n>`
  and `--max-tokens <n>` (which requires `--max-turns`). Seconds end pi at
  that wall-clock time, also inside a turn; turns and tokens are checked when
  pi starts a turn. At a limit sk sends SIGTERM to pi's process group, then
  SIGKILL after 5 seconds, ends the output with a `sk_limit` line and exits
  with the new code 4. Output passes through byte for byte; a `sk_limits`
  line follows pi's first line, and a turn without token usage adds one
  `sk_warning` line. Without `--headless` the flags are refused. After pi
  exits, sk reads pi's stdout for at most 5 seconds more and gives its own
  output at most 5 seconds more to reach its reader. It keeps pi's exit code,
  and exits 1 when its reader went away, also after pi exited.
  A second Ctrl-C that forces sk out sends SIGKILL to pi's group first.
- New commands `sk audit list` and `sk audit notices` read the World API
  journal and its withdrawal and deletion notices, one page of at most 100
  rows per call, with `--before <id>` for older rows. Both need an
  administrator login. Client addresses in journal rows are left out unless
  `--show-addresses` is given. JSON results use the kinds `audit_list` and
  `audit_notices`. `hostedRoutes` in `@spellkave/host/node` gains
  `audit-list` and `audit-notices`. `audit notices` needs a World API that
  serves `/v1/audit/notifications`.
- A player command whose session daemon cannot read the world, because the
  world's consumed tables, calls or row shapes differ, no longer fails with a
  generic `startup_failed`. The code compares the world module version with
  the bindings version of this sk: `client_outdated` when the world is newer
  (update sk), `world_outdated` when it is older (use a client built for that
  version or ask the world operator), and `binding_mismatch` when they are
  equal or the world version is unknown. The message names both versions;
  with `--format json` the error carries `world_version` and
  `bindings_version`. Only the `x.y.z` core of a version is forwarded.
- `connect()` gives the same version-dependent advice in `BindingDriftError`
  and `BindingShapeError`, which gain `bindingsVersion` and `moduleVersion`.
  `plainVersion`, `compareWorldVersion` and `bindingMismatchAdvice` are new
  exports of `@spellkave/world-client`. `DaemonStartupError` gains
  `worldVersion` and `clientVersion`.
- `sk --live query --kind spatial_environment_state --source live` lists the
  environment state in force per place, edge or location. The clock writes its
  own rows (`bundle_id` "") beside the seeded ones, and the query shows only the
  winning row, marked `set_by: "world"` or `"bundle"`. The query id is
  `<target>::<state_id>`. `--kind autonomy_jobs --source live` lists and finds
  the autonomy jobs of a world; the server shows them only to the world
  operator and the assigned world owner, so other callers get an empty list.
  `spatial_environment_state` is live only: without `--live` it is refused.
  `--kind autonomy_jobs` without `--live` answers from the scratch workspace
  with an empty list and guidance on how to read the world. `sk get` for a name that is no manifest row kind,
  such as `pending_autonomy_job`, no longer points at the live query.
- `spellkave_define_affordance` writes movement and sense outcomes with the new
  optional `movement_descriptor`, `sense_query_kind`, `sense_visibility` and
  `discovery_validated`, and stores an `outcome_expression_source` beside an
  action. It no longer refuses an action together with an expression. It
  refuses two kinds of outcome in one call and treats a blank string as not
  given.
- `spellkave_define_niche` takes an optional `provider`: `place` (the default,
  as before), `actor` or `entity`.
- `spellkave_define_condition` takes an optional `claim_lock`. Conditions
  written without it are unchanged.
- `spellkave_define_trace_kind` takes an optional `kernel_role`, such as
  `Departure`.
- `spellkave_write_rows` takes an optional `also` list of further row kinds.
  All rows of the call are validated and saved together or not at all, so an
  outcome graph and its root node can be written in one call. Calls without
  `also` behave as before.
- `spellkave_author_place` extends a place graph that a local target holds
  and the scratch workspace lacks: a call that names no graph field writes
  only its nodes and edges and leaves the graph row, anchor included, as the
  target has it. Before, such a call staged a rewrite of the graph row. To
  rewrite the graph, name a graph field such as `substrate`. Edges of an
  extending call may name the graph's nodes in the target and in scratch.
  `spellkave_link_places` finds its nodes in a local target as well. Calls
  against a live world are unchanged.
- `sk delta export [<delta.toml>] [--out <file>] --against <roots...>` writes
  the scratch workspace, or a named delta, as a file to keep: the same rows
  without the `[[bundles]]` headers that the write tools scaffold for bundles
  a root defines. Such a header replaces the root's bundle row when the file
  is merged or sent. `sk delta inspect` reports these headers in
  `scaffoldHeaders`, and `spellkave_apply_manifest_delta` answers with a
  `warning` when a sent `toml` carries one; it still applies the text as
  given.

## 0.9.3 — 2026-12-24

- A player command whose body is not among the signed-in identity's
  controlled bodies, or has no stored location, now fails before dispatch
  with an actionable message.
  With `--format json` the error has scope `usage`, code
  `actor_not_controlled` and phase `resolve_actor`; other daemon startup
  failures carry code `startup_failed` and their phase. `@spellkave/host/node`
  exports `DaemonStartupError`. The session daemon now starts as
  `node --import <tsx loader> <daemon bin>`.

## 0.9.2 — 2026-12-19

- `sk world owner set` now sends the confirmed identity with the owner change.
  Owner changes with `--confirm` fail with HTTP 400 `invalid_request` against
  a world API older than ops 0.15.5.

## 0.9.1 — 2026-12-18

- Update the CLI and SDK to use `@spellkave/bindings`, `@spellkave/validate-wasm`
  and `@spellkave/authoring-wasm` 4.6.1. The world API remains at epoch 4.
  The bundled bindings now expose the `hosted_organization` table and the
  `r_set_hosted_organization` reducer added in server 4.6.0, so subscribing to
  that table or calling that reducer fails on 4.5.0 worlds that lack them.

## 0.9.0 — 2026-12-18

- Manage hosted worlds through the [world API](docs/cli/configure.md#hosted-worlds-and-machines).
  `sk world list` still lists local profiles. Use `sk world list --hosted`
  for hosted inventory and `sk world show <name>` to check a database identity.
  Replace the pilot `sk world create --target test` with
  `sk world create [name] --owner <user-id> --server-version <vX.Y.Z>`.
  For test, pass `--api-url https://api-test.spellkave.com` or configure the
  API origin in the profile.
- Use `sk world owner set` and `sk world readers set` to manage access.
  Withdrawal, restoration, deletion and clearing ownership require the
  database identity as confirmation.
- Administrators can list, create and remove applications with `sk machine`
  and rotate credentials with `sk machine secret add` and
  `sk machine secret retire`. New secrets go only to a new private file
  supplied with `--secret-file`. Retry a write with the same `--request-id`.
- One personal login per environment covers worlds and the API. The CLI
  caches separate access tokens and shares one rotating refresh grant.
  For AuthKit person profiles, use the world URL as `--audience`.

- `sk area fix` shows one worked example: a verbatim refusal, the
  `sk docs --query` call and the repair page it ranks first. JSON carries it
  as the area's `note`.

The plugin contract remains at version 1. Plugins with an SDK peer range
ending at `<0.9.0` need a compatible release before upgrading the host.
See the [plugin dependency contract](docs/cli-plugin/index.md#dependency-contract).

## 0.8.3 — 2026-12-18

- `sk docs --query "<exact error text>"` ranks the repair page that quotes
  the error: a repair page's body counts like its summary. For example
  `predicate_rejected` now finds `empty-predicate-source` first.

- An unknown `sk docs <id>` now says that a plugin's pages open with
  `sk area <plugin> --page <id>`. Tool-call answers are unchanged.

- `sk explore search --help` names row kinds for `--kind`: `place_nodes` for a
  place, `place_graphs`, `entity_definitions`, `entities` and `actors`.

- `sk docs cli/plugins` serves the plugin guide: define a plugin, ship its doc
  pages and share the host SDK through peer dependencies. A test runs its
  manifest example and its doc page commands. The skill names the page.

- Server reference pages may name their subsystem in an optional `system`
  front matter field; `AuthoringDoc` gains optional `system`. `sk area client`
  then groups tables, reducers and views by subsystem rather than by folder.
  Pages without the field keep their folder group.

This additive patch retains the plugin contract (version 1) and the operator
peer range `<0.9.0`. `AuthoringDoc` gains optional `system`; `sk area client`
groups by it once a bindings release emits the field, and keeps folder groups
until then. Plugin pages still open through `sk area <plugin> --page <id>`.
Packed compatibility with world-node 4.6.0 and Ops 0.14.0 is checked before
release. It changes no server permissions or admission policy.

## 0.8.2 — 2026-12-18

- Browse guidance by topic area with `sk area <area>`: start, build, play,
  query, worlds, fix and client. An area view lists its commands with one line
  each, then its pages in groups with counts; `--group <group>` lists one
  group's pages. Areas come from page and command metadata. `--format json`
  returns the same view as one record. `sk help area` lists the areas.

- Plain `sk` prints an overview on stdout: the current context, one line for
  newcomers and a table of the topic areas with when to use each and the
  `sk area` command that opens it. `--format json` prints the same overview as
  one `overview` record; before, plain `sk` wrote text to stderr only. The
  packaged SKILL.md now points to plain `sk` instead of repeating guidance.

- Each loaded CLI plugin gets its own row in plain `sk` and its own
  `sk area <plugin>` view, built from the plugin's command tree. The view lists
  every plugin command with one line and says when the plugin ships no pages.

- A CLI plugin can ship doc pages through the optional `docs` field of
  `definePlugin`. `sk area <plugin>` lists them by kind and `--page <id>`
  prints one; older hosts ignore the field.

- Plain `sk` prints the agent skill: a first line with version and path, one
  context line, then the skill with the live topic-area table. The skill maps
  common tasks to one command each and adds check-and-fix checklists.
  `sk skill` prints the same skill as a SKILL.md file with front matter;
  `--format json` returns name, description, text and path. `sk help` names
  the skill first. `sk skill path` still works but is no longer listed.

- Machine accounts sign in with `sk login --client-credentials`. The client ID
  comes from `--client-id` or the profile; the secret comes only from a private
  file (`--client-secret-file`) or a named environment variable
  (`--client-secret-env`), never from a flag value. Stored tokens renew within
  60 seconds of expiry and re-read a rotated secret; a refusal keeps the
  previous credential. The expected audience and an optional OAuth resource are
  separate profile settings. See [configure](docs/cli/configure.md).

This additive patch retains the plugin contract (version 1) and the operator
peer range `<0.9.0`. Hosts before 0.8.2 ignore a plugin's `docs` field, so a
plugin that ships pages still loads there; it needs `@spellkave/cli-plugin`
0.8.2 only to type-check the field. Packed compatibility with world-node 4.5.0
and Ops 0.13.1 is checked before release. It changes no server permissions or
admission policy.

## 0.8.1 — 2026-12-17

- Select visible movement, manipulation and sensing targets by name with the
  optional `target` argument. Existing IDs and revision/handle addressing keep
  working. Unknown or ambiguous names return visible choices; the server still
  judges the attempt. See the [player workflow](docs/guides/run-and-test/cli-workflows.md).
- Read opted-in public ground items with exact decimal quantities, stable keys,
  received-place relations and item annotations. Export the optional reader
  definition policy type; the Ops plugin sets it. Hidden, contained and private
  records remain outside the server's public frame. The coordinated bindings,
  validation and authoring Wasm packages are pinned to server 4.5.0.
- Explain ordinary unmet requirements, missing capabilities and turn restrictions
  as player refusals when unrelated valid candidates accompany a failed action.
  Keep configuration wording for malformed outcomes and evaluation failures.
- Build and play the [First Life series](docs/guides/run-and-test/first-life.md)
  from the first meal through currents and food to
  [sensing](docs/guides/run-and-test/sensing.md) and
  [harm and shelter](docs/guides/run-and-test/harm-and-shelter.md). Separate author
  and player paths carry the same Cell between chapters. Tutorial checks read
  grants on the authored Cell; they do not establish player story completion.

This additive patch retains the plugin contract and remains inside the existing
operator peer range `<0.9.0`. Packed compatibility with world-node 4.5.0 and the
Ops 0.13.0 candidate is checked before release. It changes no server permissions
or admission policy.

## 0.8.0 — 2026-12-17

- Request a private test world with `sk world create --target test`, the
  separate management MCP server or the TypeScript world operations.
  [Self-service](packages/spellkave-author-tools/docs/hosted-world-roles.md#request-a-test-world)
  is off by default. Production provisioning stays with the operator.
- Assigned owners can [preview and edit existing rows](docs/guides/run-and-test/first-meal.md#change-something-that-exists)
  with `applyset_apply`. Pass the dry-run preview digest to commit. Existing
  runtime rows are preserved by default, even with `--force`. Unchecked
  writes require explicit row names. The SDK rereads before sending and
  checks the result, but concurrent writes can still race the commit.
- MCP clients can request progress and cancel individual calls while keeping
  the session open. Cancellation cannot undo a dispatched reducer. The MCP
  adapter accepts subject fields declared by the tool schema and continues
  to reject attempts to override the session binding.
- After sensing, see newly learned entities and their knowledge source.
  `orient` retains the active body's memory separately from current occupancy.
  The [sensing workflow](docs/guides/run-and-test/cli-workflows.md#read-what-sensing-learned)
  distinguishes an empty result from unavailable knowledge.
- Continue First Life with [Currents](docs/guides/run-and-test/currents.md)
  and [Food is a thing](docs/guides/run-and-test/food-particles.md).
  The [hosted roles guide](packages/spellkave-author-tools/docs/hosted-world-roles.md)
  adds six examples of author, DM and player permissions.

## 0.7.8 — 2026-12-17

- Read [First Life, chapter 1: The first meal](docs/guides/run-and-test/first-meal.md)
  with `sk docs first-meal`, or find it with the words cell, feed and first life.
  Separate author, player and anonymous observer paths explain a cell that
  feeds once and refuses a second meal. The guide uses recorded hosted evidence
  and offline command checks; readers do the exercise on their own world.

This patch keeps the 0.7 plugin contract and bindings 4.3.0. It changes no
runtime API, world permissions or server admission rules.

## 0.7.7 — 2026-12-16

- Find the [hosted world roles guide](packages/spellkave-author-tools/docs/hosted-world-roles.md)
  through `sk docs hosted-world-roles`, `spellkave_docs` or
  `getAuthoringDoc("hosted-world-roles")`. Check the server and database
  separately from the account and world owner before making changes.

## 0.7.6 — 2026-12-16

- Discover and read public views with `publicReaders` from
  `@spellkave/world-client`, `sk --live public_readers` or the
  `spellkave_public_readers` MCP tool. The world must offer a public view.
- Use `describePublicReader` and `projectPublicFrame` for scope, map references,
  clock readings and counts. New families and their original fields remain
  available to generic clients. See the [observer guide](packages/spellkave-author-tools/docs/reading-a-world.md).

This patch keeps the 0.7 plugin contract and bindings 4.3.0.

## 0.7.5 — 2026-12-16

- Browser clients can import `describeVisibleRows` from
  `@spellkave/author-tools/visible-rows` to label and group received rows
  and follow visible relationships. The helper keeps original records,
  including unknown families, and leaves incomplete links unresolved.
- The [observer guide](packages/spellkave-author-tools/docs/reading-a-world.md)
  shows how to describe one frame without making any network requests.

This patch keeps the 0.7 plugin contract and bindings 4.3.0. It changes no
world permissions or server admission rules.

## 0.7.4 — 2026-12-16

- Find the observer guide with `sk docs --query spectator` or
  `sk docs --query "read only observer"`. The guide explains hosted admission,
  scoped visibility and the limits of an observer role. The package and MCP
  documentation tools serve the same guide.
- Check whether a player already holds a body before trying to claim a
  seat. The playable seats and empty scene guides cover both paths.
- Verify published packages with the updated offline peer dependency check.

This patch keeps the 0.7 plugin contract and bindings 4.3.0. It changes no
world permissions or server admission rules.

## 0.7.3 — 2026-12-16

- Fix: preserve entity quantities across package, daemon, CLI, MCP and Pi
  instance reads. Binding bigint values become exact decimal strings; existing
  number and string inputs keep their representation. Direct package callers
  now receive strings for bigint quantities instead of raw bigint values; use
  `BigInt(quantity)` when integer arithmetic is needed, avoiding `Number` for
  values beyond the safe integer range.
- Docs: ship account and profile configuration guidance in the searchable corpus
  for players and authors. Explain browser account reuse, separate login and
  world profiles, deliberate identity replacement, and access-token renewal
  versus a revoked refresh grant. Offline simulated checks cover these steps;
  hosted account walkthroughs remain unverified.
- Docs: diagnose a missing character with the owner's authored-actor query when
  instance reads are unavailable. Distinguish an empty inventory from incomplete
  coverage, and explain that this fallback cannot establish tags or placement.
- Tests: isolate docs host parity cases and resolve Vue explicitly in the docs
  chrome fixture. Extend packed consumer and adapter checks for lossless entity
  quantities without changing tool parameters or role boundaries.

SDK 0.7.3 retains the 0.7 plugin contract and server/bindings 4.3.0 requirement.
Existing compatible plugin peer ranges remain valid; no plugin upgrade is
required solely for this patch.

## 0.7.2 — 2026-12-15

- Fix: installed CLI commands select the emitted OIDC refresh worker even when
  their module loader adds a namespace query to the JavaScript module URL.
  Expired access tokens can refresh through the shared login credential without
  signing in again while the provider still accepts the refresh grant.

- Docs: define the external CLI plugin dependency contract: shared SDK packages
  use peer ranges within a compatible minor series, with one runtime copy.
  Explain the npm bundling trap that can leave exact nested SDK pins empty,
  and verify a packed peer plugin offline in the existing consumer check.

- Feature: `sk seat list` discovers playable seats visible to the caller, and
  `sk seat claim <seat>` claims a primary seat only for the caller. Publisher and
  owner authority still governs provisioning; discovery grants no additional rights.
- Fix: read authored actor inventory through admitted public snapshots and
  report unavailable live query reads instead of presenting them as empty results.
  Literal instance tags are searchable on both actor and entity facets.
- Fix: accept legacy tuple schemas in the MCP adapter's private validator while
  preserving the advertised schemas and default validation for other shapes.
- Fix: preserve trailing Markdown whitespace in CLI prose, matching MCP and Pi.
- Docs: diagnose missing player seats and empty scenes from symptom searches,
  with offline commands checked against a pinned public First Cell manifest.
  Show page source history, documentation checks and tutorial verification as
  separate evidence, and bind generated references to their source inputs.
- Tests: gate CLI, MCP and TypeScript adapter conformance and registry drift,
  including authorized success, world rejection and infrastructure errors.

SDK 0.7.2 retains the 0.7 plugin contract and server/bindings 4.3.0 requirement.
Existing compatible plugin peer ranges remain valid; no plugin upgrade is
required solely for this patch. Hosted walkthroughs remain unverified.

## 0.7.1 — 2026-12-15

- Feature (owner-tier): `sk world add --url` adds a hosted-identity
  world reachable at another HTTPS or loopback URL.

## 0.7.0 — 2026-12-15

- **Breaking:** SDK 0.7.0 requires `@spellkave/world-node` >= 4.3.0 registered
  under `node`. Local lifecycle verbs moved from `sk world` to `sk node`;
  older plugins claiming `world` make `sk` refuse with upgrade instructions.
- **Breaking:** `--local-publisher` is a deprecated alias of `--owner`,
  without the former loopback restriction. It prints a notice and will be
  removed next release, along with Pi's `--sk-local-publisher` alias.

- Feature (owner-tier): core `sk world add <database> [--profile <name>]`
  creates a hosted profile using the current login audience and credential,
  refuses conflicting destinations, and reports owner / publisher / neither.
  A saved profile with an unreachable world succeeds with `reachable: false`
  and a plain next step; cancellation remains an error.
  `sk world list` reports each profile independently, including unreachable worlds.
- Feature (owner-tier): `sk world reset <profile> --confirm <database>` resets
  local or hosted content with world admin authority and exact confirmation.
  JSON results add `world_add`, `world_list`, and `world_reset` records, decimal
  reset counters, ISO reset time, and an exact-increment verification flag.
  World reset refusals exit 2 with canonical operation rejection records; usage,
  local, and infrastructure failures exit 1; success exits 0.
  These are CLI management operations, with no new MCP/Pi roster tools.
- Feature (owner-tier): `sk agent dm <profile> --owner` unlocks the author roster
  for the publisher or assigned world owner on local and hosted worlds. Startup
  refusal exits 1 before launching Pi. The
  world client adds `readsAsWorldAdmin`; `readsAsPublisher` and caller-scoped
  read semantics remain unchanged. Shared authoring writes recognize world
  admins across CLI, MCP and Pi.

- Docs: explain owner mode and the deprecated publisher aliases in CLI help,
  the Pi roles guide and the first-world walkthrough; align local lifecycle
  guides and tutorial assertions with the external `sk node` plugin.

### Fixes

- Report a saved world profile with an unreachable world as a successful add,
  with `reachable: false` and a plain next step; cancellation remains an error.

## 0.6.2 — 2026-12-15

- **Breaking:** Pin the three server packages to 4.3.0 (world contract epoch 4).
  SDK 0.6.2 requires worlds on server 4.3.0; older worlds are refused by the
  connection contract check. Reset/republish worlds on 4.3.0 before connecting.
  The bindings add publisher-managed world ownership, an administrator-only reset with
  `config.reset_count` and `config.last_reset_at`, and optional client-ID pins for
  trusted identity audiences. A reset preserves configuration and trust but
  clears content, seats and pending work; retained generated IDs must also be
  keyed on `config.reset_count`. SDK APIs and CLI, MCP and Pi result fields and
  exit codes are unchanged.

- Docs: explain hosted login audience validation and document the planned
  owner-mode commands and local lifecycle naming.

### Fixes

- Name the bundled bindings version and, when available, the world module version
  in BindingShapeError, with the sk upgrade command across CLI, MCP and Pi.

- Accept the hosted identity environment audience during login and refresh only
  for tokens issued to the pinned sk CLI client.
- Print CLI error diagnostics once in human output, including failed OIDC login
  validation. JSON error records and exit codes are unchanged.

## 0.6.1 — 2026-12-14

- Docs: default CLI installs and updates to a user-owned npm prefix, report the
  CLI Node requirement, and explain npm install-script warnings with isolated
  CLI 0.6.0 installation checks.

### Fixes

- Name the failed OIDC response check in login and refresh errors, showing
  sanitized expected and actual issuer/audience values. Include an `offline_access`
  hint and granted scope names when a refresh token is missing. Existing
  credentials and CLI exit codes are preserved; token values stay private.

## 0.6.0 — 2026-12-14

- **Breaking:** Pin the three server packages to 4.0.0 (world contract epoch 4).
  Deploy to a fresh world and reapply manifests. Ten event-detail tables become
  caller-scoped views with unchanged subscription names and payload columns:
  `event_session_open`, `event_session_move`, `event_session_close`, `event_frame`,
  `event_turn_start`, `event_turn_end`, `event_channel_spend`, `event_boundary_fired`,
  `event_channel_window_refresh` and `event_action_recharge_fired`. Direct bindings
  accessors lose table primary-key metadata; use view iteration or SDK readers.
  Details are available only while their headers are admitted in `world_event`. SDK reader
  APIs and CLI, MCP and Pi result fields stay unchanged; `last_spend` remains
  optional when no admitted detail is available.
- Server 4.0.0 repairs missing entity placement on an applied move, completes
  disconnect cleanup at maximum control generation, preserves unrelated bodies'
  manipulation context during a binding hand-over, and fixes whitespace-only
  boolean sources in scoped applies and ordered resource writes under entity bounds.

- Serialize concurrent scratch workspace author writes across CLI, MCP and Pi so
  acknowledged rows are retained. A writer that cannot acquire the workspace lock
  within five seconds is refused with `ok: false`, `code: "workspace_locked"`,
  CLI exit 1 and an MCP/Pi tool error; it writes nothing.

- Clarify the parameterized-scenes recipe’s optional exercise and cleanup
  prerequisites, including a player seat, authored actions and a surviving
  cleanup anchor.

## 0.5.0 — 2026-12-14

- **Breaking:** `@spellkave/world-manifest` replaces `STANDING_GROUPS`,
  `COMBAT_TERMINATION_PREDICATE` and `COMBAT_WINNER_PREDICATE` with
  `standingGroupsPredicate(id)`, `combatTerminationPredicate(id)` and
  `combatWinnerPredicate(id)`. Pass the incapacitating condition ID defined by
  your world's content bundle. Each function rejects empty or malformed
  namespaced IDs; it does not check whether the condition exists. `PRESENT_GROUPS`
  remains available.

- **Breaking:** `spellkave_define_condition` requires `stacking_rule` or inline
  `stacking`, and `remove_time_policy` or inline `remove_policy`. Calls omitting
  either pair are refused across CLI, MCP and Pi. Supply ids from your own bundle
  or define the rows inline; the unresolved legacy defaults have been removed.
  Successful result fields are unchanged.

- Pin the three server packages to 3.3.5. Newly declared client reference pages
  appear in `spellkave_docs` / `sk docs` with canonical IDs: README becomes
  `index`, letters become lowercase and underscores become hyphens. Existing
  topic IDs and source paths stay unchanged. With the corpus expanded to 486
  pages, the default `spellkave_docs` index now uses grouped form
  (`index_form: groups`). The validator now reports fatal
  MF-VAL-281 for combat-grid blueprints exceeding 1,024 cells; the diagnostic
  code set and binding API are unchanged. Remove the temporary SDK rewrite
  of language-reference pages now that the package documents an empty world itself.
  Hidden, Internal and Discoverable place facts now require a place-graph grant
  reaching an uncontrolled entity (Internal and Discoverable also require internal
  read access); redacted runtime jobs now expose `job_id: runtime-job` rather than
  their stored identifiers; condition-definition deletion now rejects live
  references, including expired conditions awaiting cleanup, and whole-world
  clears use the existing MF-APPLY-024 refusal unless the definition is rewritten.

- CLI help identifies positional alternatives to required flags, including
  `sk eval`'s positional expression. Tool schemas and argument parsing are unchanged.

- Add `pnpm docs:release-corpus` to report new, removed and changed documentation
  page IDs between the released CLI corpus and the checkout. Differences exit 0;
  unreadable, empty or duplicate corpora fail.

- Add `contract/npm-publish-packages.json`, a versioned, ordered list of the
  15 SDK npm packages for release tooling.

- Expand the first-world walking readbacks and publisher profile instructions,
  clarify the packaged DSL grammar and applyset comparison workflow, and record
  an epoch-3 seed verification. Make the fireball walkthrough runnable in an
  empty world, add a runnable parameterized-scenes recipe, and clarify the
  rule-bench eval trace example.

## 0.4.1 — 2026-12-13

- Add `@spellkave/docs-theme/index-page` for static public and protected
  documentation indexes with audience filtering and a public output privacy check.

- `@spellkave/docs-theme` writes plain Markdown Status to `/raw/status.md` and
  adds `/status` to `corpus.json`, so checkout and remote page readers can read
  it. The generated entry has kind `status`, group `Status`, audience `developer`
  and `agent`, and quality `unverified`. Existing JSON fields and exit codes
  are unchanged. Page reads accept `sdk:status` for corpus route `/status`
  across CLI, MCP and Pi through the shared pages operation. Root `status.md` is reserved; the documented VitePress frame
  is replaced cleanly in the corpus and other content there fails the build.

- Add `isOperationError` and `isToolArgumentValidationError` to
  `@spellkave/tool-contracts/operation` for plugin error classification across
  package copies. Both errors carry global symbol brands, and base-class
  `instanceof` recognizes other copies while subclasses keep prototype semantics.
  SDK boundary checks use the guards. Existing JSON fields and exit codes stay
  unchanged; duplicated packages now receive the same typed classification.

- Update the pinned server packages from 3.3.0 through 3.3.1 to 3.3.3.
  The WASM packages now carry npm provenance, so installers enforcing a
  no-downgrade trust policy accept the CLI without a policy exception.

- Use `sdk.docs.spellkave.com` as the SDK documentation hostname, retaining
  `sdk-docs.spellkave.com` as an alias. Move the server documentation link to
  `server.docs.spellkave.com`. Documentation links and default site navigation
  use the contract hostnames.

- Document host installation and updates for each supported tool manager,
  including how to run `sk` outside a project.

## 0.4.0 — 2026-12-12

- The schema reader skips unknown single-key sections without inspecting their
  payloads, allowing forward-compatible server metadata. Known sections retain
  strict validation; an optional diagnostic hook reports skipped section names.

- Add the opt-in `@spellkave/cli/pages` plugin: `sk pages list`, `search`,
  `read` and `status` read current repository docs over HTTPS or from built
  checkouts. Raw reads verify SHA-256; search is bounded. Private remote sites
  require operator-provided `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`
  environment variables. New machine records are `pages_list`,
  `pages_search`, `pages_read` and `pages_status`; typed failures use exit 1.
  Status and cross-site search retain per-site failures, returning exit 1 when
  no site succeeds and exit 0 for partial success. All-failed results use the
  canonical error record with per-site results under `details`. Shared error
  renderers receive the canonical record after classification; typed usage and
  infrastructure errors retain exit 1 and their distinct scopes. Existing
  two-argument renderers remain compatible. Search adds `skipped` page
  records and continues while its body budget remains. Private URLs require global user config or the built-in
  default; project overrides are refused before any authenticated request.
  Credential file configuration is not supported. Text output strips terminal controls; structured strings stay
  raw. Configured checkout paths are relative to the config file, and opened
  checkout files are rechecked for path and file identity changes.
  Plugin `OutputSink` adds optional `rawHuman(text)` for verbatim text output.
  `sk docs` help distinguishes the installed corpus from current repository pages.

- Include `@spellkave/docs-theme` in its first shared SDK npm release, bringing
  the release set to 15 packages. Every SDK tarball includes LICENSE and NOTICE.

- **Breaking:** `AuthoringDocKind` loses `example`. Retype the nine worked
  manifest example pages as `recipe` and refuse `example`
  as a page kind. Kind values exposed by docs metadata, search and the site corpus
  follow the recipe classification; `example` and `examples` searches still find
  the walkthroughs through their tags. Existing ids and quality evidence stay intact.

- `sk login` works without flags against the hosted service. Explicit flags and
  profile `[login]` settings override the hosted defaults. Other issuers require
  their own client ID and audience in flags or profile settings. Browser PKCE
  callbacks use the loopback root `/`; other paths return 404 without ending sign-in.

- `@spellkave/docs-theme` ships one-line sidebar entries with ellipsis and full
  titles on hover. Pass the sidebar to `docsConfig`; labels are escaped as plain
  text, including quotes, angle brackets and ampersands.

- Add `@spellkave/docs-theme` with shared VitePress chrome, build-time revision
  and UTC date, a Status frame, a separate top bar for site links, and public
  `/corpus.json` and `/raw/` artifacts.
  The corpus describes all tracked Markdown and pinned-package pages; undeclared
  metadata is labeled at build time.
  The SDK publishes tracked and pinned-package pages only, groups repository
  records in the sidebar, and uses deployment URL overrides until the contract
  hostnames are available. Status data is attached only to its own page, and
  check results from other revisions are labeled stale.

- Docs serve all front-mattered client guides, references, changelog and topics
  from the pinned bindings package, with searchable path ids and resolved page links.
  `sk docs <id> --meta` exposes quality, evidence, updated date and package
  provenance when available across CLI, MCP and Pi.

- Search all eligible docs for the caller's audience across CLI, MCP and Pi,
  including unverified pages. Verified pages win score ties; other hits carry
  their quality word. **Narrowing:** default index `ids` now contains only
  verified page IDs. The index counts the rest by directory and quality;
  existing `doc_paths` lists group members. Planned
  and historical pages remain direct-fetch only. Unverified coverage uses a
  shrink-only count ratchet.

- First-world and first-place instructions grant walking with `actor_capabilities`
  rows without binding a login, leave player identity binding to player creation,
  use live scene node IDs, and explain readiness checks before retrying publish.

- Shared operation HTTP failures now identify the method, host and port, and
  available transport codes (or timeout), omitting credentials, paths and queries.
  CLI infrastructure connection errors add a text retry hint for unreachable or
  starting servers, with a status command for local worlds. JSON error fields
  and exit codes are unchanged; the public `message` text is more specific
  across CLI, MCP and Pi when using the shared HTTP host.

- Separate pending login grants from refresh rotations. Background resolution
  recovers only matching refresh rotations; explicit login discards an unfinished
  login with a notice and requires fresh identity-change consent. Profile settings
  are written only after credential installation.

- Preserve unrecovered OIDC rotations before login writes; interrupted seed
  requests warn the grant may be spent. Seed stdin is bounded to 30 seconds and
  non-regular files are refused without blocking. Identity changes require
  `--force` and report `replaced_identity` in JSON plus a text notice.

- Import machine-persona OIDC refresh seeds with `sk login --seed-file <path|->`.
  Private file/stdin input, settings conflict checks and locked rotation persist
  credentials without a browser. Successful import reports `seed_consumed: true`
  in JSON and explains consumption in text; the input seed is kept unchanged.

- Server packages are pinned to 3.3.0. Consumers that pin
  `@spellkave/validate-wasm` must update that pin to 3.3.0 too.

- Reading worlds that run server 3.3.0 no longer fails on the new Environment
  schema section.

## 0.3.1 — 2026-12-12

- `spellkave_docs` adds the optional public tool parameter `meta` (`sk docs <id>
  --meta`) to show page quality, evidence, updated date and package provenance.
  Opened-page `details.metadata` gains additive `quality`, `quality_evidence`,
  `updated` and `provenance` fields across CLI, MCP and Pi. Source dates and
  provenance are omitted when unavailable. Lists label only pages whose quality
  is unverified, planned or historical.

- Discard failed login journals and ignore stale journals during refresh so a
  working login remains refreshable after a rejected re-login.

- Keep working OIDC credentials intact on failed re-login by journaling grants
  separately. Valid-token resolution avoids the lock; refresh waiters outlast
  the bounded holder and re-read credentials. SIGTERM cleanup is worker-only.
  Pending-only state reports signed out without an expiry; deterministic
  pending validation failures require login again.

- Harden OIDC login storage: authorization is cancellable and holds no lock;
  successful grants are saved before claim validation, stale locks recover
  automatically, and existing non-OIDC credentials are refused. Re-login keeps
  the profile mode while rewriting TOML without comments. MCP and Pi use
  asynchronous refresh; synchronous compatibility refresh has bounded budgets.
  Packed-consumer checks now exercise emitted and bundled refresh workers.

- Add CLI `sk login` / `sk logout` for public OIDC clients, preferring device
  authorization with a loopback PKCE fallback. Profiles may contain identity
  without a role, body or world connection; connected commands require explicit
  world settings. Issuer, client ID and audience require flags/profile settings.
- Store login tokens privately and refresh through the shared Node credential
  resolver used by CLI, MCP and Pi, with serialized refresh-token rotation.
- New login/logout JSON records expose signed-in state and expiry, never tokens;
  login reports issuer/subject and `identity_source: "world_handshake"`.
  Profile `config view` adds `login` state/expiry fields. Existing profiles and
  credential kinds remain supported. Text remains the CLI default.
- Installed `sk` checks for CLI updates in the background at most daily and
  uses cached results to notify on a later text-mode run, on TTY stderr only.
  Set `SPELLKAVE_NO_UPDATE_CHECK=1` to opt out; CI, structured output and SDK
  checkouts stay quiet. Installation guidance covers lockfile pins with a
  dependency bot and tool-managed globals or `npx @spellkave/cli@latest`.
- Text output leads with a one-line refusal or error before tables and details,
  and repeats it on stderr. JSON, JSONL, TOON and exit codes are unchanged
  (existing profiles still exit 2).
- Docs and explain follow-up hints use the host's call syntax; `sk docs` help
  names the CLI command. Page content and structured results are unchanged.
- Server packages are pinned to 3.1.2. Consumers that pin
  `@spellkave/validate-wasm` must update that pin to 3.1.2 too.
- The first-world tutorial clarifies local world setup and readiness, complete
  walking prerequisites and verification, headless DM/player runs, and cleanup
  scoped to the run's world and player profile.


## 0.3.0 — 2026-12-12

### Breaking: sk prints text by default

- Every command prints text on terminals and pipes. Add `--format json` where
  you parse sk output (`jsonl` remains an alias with the same output).
  Real tool prose is printed directly; JSON dumps of details use the existing
  readable projection. MCP and Pi content is unchanged.
- `sk version` now prints text. Migrate `sk version | jq ...` to
  `sk version --format json | jq ...`.
- `explain --human` is removed and now reports a usage error (exit 1).
  Omit the flag or use `--format text`; use `--format json` for structure.
- Explore no longer defaults to TOON. Add `--format toon` to keep that form;
  text mode keeps copyable follow-up commands and the user's global flags.
- Select map file types with `map-render --file-format html|svg`. The old
  `--format html|svg` spelling remains accepted for these two values only;
  use `--format json|jsonl|toon` to select structured command output.
- Config `output.format` accepts `text`, `json`, `jsonl` and `toon`;
  legacy `auto` and `human` remain accepted and now mean text.
- `--format` works before or after every verb. Help remains text-only.
  Inline images require stdout to be a TTY; pipes receive text/inventory.
- `sk explain` prints readable prose by default. Existing single-entry JSON
  fields and MCP `structuredContent` stay unchanged. Its omitted-id discovery
  behavior and the removed `--human` flag change exit behavior as described here.
- Omit the id for `explain table`, `explain view` or `explain reducer` to list
  public names and one-line summaries from the pinned bindings. Lists fit
  the same 6,000-character transport envelope as the docs index. Large lists
  group names by prefix with counts; pass `--prefix <name-prefix>` to narrow.
  The new list details have `ok`, `shape: "list"`, `kind`, optional `prefix`,
  `total`, `list_form` (`names`, `groups`, or `count`), `entries` (`id` and
  `summary`), and optional `groups` (`prefix` and `count`). Calls without an id now succeed
  for these three kinds; other kinds still require an id.
- Unknown docs and queries exactly matching a public world API name add a
  text line pointing to explain. Docs structured fields and exit codes are
  unchanged across CLI, MCP and Pi.

### Breaking: served examples and explore summary

- Breaking: `sk explore summary` now requires `--tag <tag>` and has no default
  tag. Add one or more `--tag` flags to existing summary calls.
- Breaking: served examples are self-contained. Consume the returned complete
  manifests and dependencies instead of assuming pre-seeded external definitions.

## 0.2.1 — 2026-12-12

### Faster author queries and validation

- Author validation borrows only the target rows referenced by the scratch
  workspace, reducing work on large targets while preserving validation of
  incoming bundle tags.
- Author queries and validation reuse a local read snapshot, greatly reducing
  repeated file reads. Edits by other processes to a local target become visible
  within about two seconds; the target's own writes are visible at once.
  `AuthorTarget.readSnapshot(refresh?)` captures a read view for one synchronous
  operation; pass `true` to refresh it immediately.

### Server package versions

- Server packages are pinned to 3.1.1. Consumers that pin
  `@spellkave/validate-wasm` must update that pin to 3.1.1 too.

## 0.2.0 — 2026-12-11

### Breaking: `spellkave_docs` answers are text plus ids

One answer used to carry every index entry or hit twice: as JSON text in
`content` and again in `details`, each entry with its own metadata block. Now
the text a model reads is in `content` and the structure in `details`. Only
the selectors a program passes back (`ids`, `groups`, `matches`, `section`)
are in both. Same on CLI, MCP and Pi. The player MCP no longer repeats the
structured result as JSON text: `content` is the text, `structuredContent` the
structure, so a client that shows the model only `content` gets the text.

- Index and hits: the text holds one `id | title | kind | summary` line per page
  (summary cut at 90 characters; `|` and line breaks in a cell are flattened);
  `details` is `{shape, metadata, ids}`. Removed from `details`: `index[]` and
  `hits[]` with their `metadata`, `topic`, `rel`, `title`, `kind`, `summary`,
  `has_example`, `score`, `excerpt`, `body`, `body_chars`.
- The index stays within 6,000 characters as the corpus grows. It takes the
  first form that fits, named in `details.index_form` with the page count in
  `details.total`: `full` lines, `short` (summaries cut to one common length),
  `titles` (`id | title`), `ids`, `groups`, or `count`. A `groups` answer lists
  id prefixes, cut at a folder (`topics/`) before inside a name
  (`topics/subject-1*`), each with its page count and example titles, every
  group smaller than the list; `details.groups` holds them and `ids` is empty.
  Every page is listed within three calls, tested to 5,000 pages. When nothing
  fits, `count` gives only the page count and points to search. The work is
  linear in the page count.
- The docs build rejects a page whose id is not lowercase letters and digits
  joined by `-` or `/`, is longer than 80 characters or equals a page kind,
  and a listable page whose title is longer than 120 characters; the error
  names the page (and, for a server page, the bindings version).
- `doc_paths` also matches a kind and an id prefix ending in `*`. Without
  `query` it lists the index pages it selects, so a group's count is what the
  call lists; a reference page is listed when named by its exact id; never an
  unverified page. An unknown folder answers with the nearest names.
- `limit` returns at most 10 hits; hits keep their summaries whatever form the
  index takes.
- An unknown `doc` answers `{ok: false, error: "unknown_doc", doc: null}` with
  the index fields (`ids`, `index_form`, `total`); `unknown_id` is removed. An
  unknown or ambiguous `section` answers `{ok: false, error:
  "unknown_section", doc: null, matches?}`; `unknown_section`, `doc_id` and
  `headings` are removed, and the names to choose from are lines in the text.
  Caller text is quoted in the text only, cut at 80 characters.
- `doc`: the page text is in `content`. `details.doc` keeps `rel`, `kind`,
  `tags`, `body_chars`, `section`, `section_anchor`, adds `topic`,
  `has_example`, `example_chars`, `truncated`, `section_chars`, `part`,
  `parts`, and drops `title`, `summary`, `body`, `headings`, `oversized`,
  `hint`, `tools`, `toml`, `walkthrough`, `expectedDiagnostics` and its own
  `metadata` (kept once at the top, without `links`). A page comes whole when
  the answer stays within 4,000 characters, else as an outline: title,
  summary, one line per section name (exactly as `section` accepts it; deeper
  headings left out first, then the rest counted), and the size of the whole
  page and its worked example.
- The worked example (walkthrough, TOML, expected diagnostics) leaves the
  default fetch: `section: "Worked example"` opens it (on a page with its own
  "Worked example" heading, after that section's text), `full: true` adds it.
- A `section` over 8,000 characters comes in parts unless `full` is set (it
  used to be outlined past 20,000): the first line of each part names the part,
  the next one (`section: "Heading (part 2)"`), `full` and the subsections; a
  heading that itself reads "… (part 2)" still wins, and a part past the last
  says how many there are.
  Parts are cut at a line break, keep code fences whole and split no
  character. `outline` no longer wins over `full`.
- A version mismatch, and an unverified page, are said in one line at the top
  of the text, not only in the metadata.
- The collection metadata of index and hits has its own status (`implemented`).
- Sizes are counted as hosts send them: UTF-16 units of the JSON of the MCP
  result (`docsEnvelopeChars`).
- `@spellkave/author-tools`: new `answerDocs`, `docsToolResult`,
  `docsIndexAnswer`, `docsLine`, `docsEnvelopeChars`, `docSectionNames`,
  `selectDocsPages`, `sectionPart` and the ceiling constants
  (`DOCS_LIST_ENVELOPE_CHARS`, `DOC_FETCH_ENVELOPE_CHARS`, `DOC_SECTION_CHARS`,
  `DOCS_QUERY_LIMIT_MAX`, `DOCS_ECHO_CHARS`); `fetchDoc` returns
  `{text, details}`; `DocFetchResult` is removed (see `DocFetchDetails`);
  `DOC_OVERSIZE_CHARS` and `SECTION_OUTLINE_CHARS` are removed; `DocQueryHit`
  loses `excerpt` and `body`.
- `sk` renders docs answers as their text; its output no longer special-cases
  the removed `tools`, `headings`, `hint` and `oversized` fields.

### Breaking: the hand-kept docs corpus is retired

Every served page now carries its own front matter; the hand-kept page list
and the separate worked-example metadata files are gone.

- These exports leave `@spellkave/world-manifest` (root and `./tooling`)
  without an alias: `mergeAuthoringDocExample`, `listManifestPackageDocs`,
  `listAuthoringExamples`, `getAuthoringExample`, `queryAuthoringExamples`
  and `renderAuthoringDocsIndex`. `@spellkave/author-tools` (root and
  `./docs`) gains `listAuthoringExamples`, `getAuthoringExample` and
  `queryAuthoringExamples`; an example's `intent` is still its own summary,
  also where a concept page owns its id (`dm-oversight`,
  `damage-type-routing`), and its `tags` now include the concept's.
- `docs/manifest-format.md` and `docs/dsl-grammar.md` leave the
  `@spellkave/world-manifest` tarball. Both pages are served from the pinned
  `@spellkave/validate-wasm` (`docs/`), rewritten for an empty world as the
  removed sync script did: no channels, anchor kinds or scheduler are
  preloaded, and `core/` example ids that are not kernel or runtime ids read
  `garden/`. A docs check fails once the pinned package no longer needs the
  rewrite.
- Pattern pages have kind `pattern` instead of `guide`: their index line,
  the `kind` in a doc's details and `doc_paths: ["pattern"]` change. Four are
  indexed: `patterns/container-with-loot`,
  `patterns/consumable-inventory-consume`,
  `patterns/cross-party-capability-gate` and `patterns/equip-gated-modifier`.
- Repair tags keep their spelling (`ApplyStatus`); `$sender`, `item:` and
  `entity:` became `sender`, `item` and `entity`, which a search term matches
  exactly.
- The docs viewer lists unverified pages in their own sidebar group, and
  marks them "(unverified)" where a guide index lists them.

### Breaking: the docs corpus moves to `@spellkave/author-tools/docs`

The served authoring docs are built from page front matter in
`@spellkave/author-tools`. These exports leave `@spellkave/world-manifest`
(root and `./tooling`) without a deprecated alias; import them from the new
browser-safe entry `@spellkave/author-tools/docs`:

| Removed from `@spellkave/world-manifest` | Import from `@spellkave/author-tools/docs` |
| --- | --- |
| `listAuthoringDocs` | `listAuthoringDocs` |
| `getAuthoringDoc` | `getAuthoringDoc` |
| `queryAuthoringDocs` | `queryAuthoringDocs` |
| `authoringDocMetadata` | `authoringDocMetadata` |
| `authoringCollectionMetadata` | `authoringCollectionMetadata` |
| `authoringDocSourcePath` | `authoringDocSourcePath` (now returns an installable specifier, see below) |
| `PLAYER_DOCS_COLLECTION_ID` | `PLAYER_DOCS_COLLECTION_ID` |
| `authoringCorpusRevision` | `authoringCorpusRevision` |
| `DOC_LINK_LIMIT`, `DOC_LINK_BYTES` | `DOC_LINK_LIMIT`, `DOC_LINK_BYTES` |

`@spellkave/author-tools` drops `excerptDocBody` and `DOC_EXCERPT_CHARS`: a
search hit carries the page summary, not a body excerpt.

- `authoringDocSourcePath(id)` returns a specifier to resolve, such as
  `@spellkave/author-tools/docs/first-place.md`,
  `@spellkave/world-manifest/docs/dm-oversight.md` or, for a server page, the
  file in `@spellkave/bindings/docs/client/`. It is `undefined` for guides kept
  only in the repository. It used to return a path relative to
  `@spellkave/world-manifest/docs/`.
- `@spellkave/world-manifest` adds no new export for docs. Its
  `AuthoringDocKind` gains `overview`, `recipe`, `pattern` and `tutorial`.
- The tool pages (first-place, the onramp README and twelve others) ship in
  `@spellkave/author-tools` under `docs/`, readable through the
  `@spellkave/author-tools/docs/*` export.
