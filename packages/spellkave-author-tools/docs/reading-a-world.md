---
title: "Reading a running world: spectator and observer limits"
summary: "Read authored rows and plan browser observation using shipped admission, scoped visibility, coverage, role and seat contracts."
kind: guide
tags: [get, describe, query, inspect, spectator, observer, browser, visibility, admission, coverage, seats]
audience: [author, developer]
quality: unverified
---

# Reading a running world: spectator and observer limits

Use this guide when authoring an observation role or building a browser world
view. A spectator UI can omit every game control while its connection still
has authority to act. A role called `observer` does not establish a server
restriction. Ordinary connections and public HTTP reads have separate contracts.

Check [hosted world roles and environments](./hosted-world-roles.md) before choosing a world or account.

## Discover public reader roles

A world module offering the public reader route can publish snapshots without
giving the browser a player session. This requires a compatible module and an
explicit public scope. The presence of the CLI command alone proves neither.

With the world origin in `SPELLKAVE_URL` and database in `SPELLKAVE_DB`, run
`sk --live public_readers` to discover views. Run
`sk --live public_readers north` if the list includes `north`. Use the exact
ID returned by your world. The command sends a credential-free GET.
In an MCP host offering `spellkave_public_readers`, use `{}` to list views
or `{"reader":"north"}` to read one. The host chooses the target and may
itself require an existing session.

```ts
import { publicReaders } from "@spellkave/world-client";
const views = publicReaders({ url, db });
const choices = await views.discover();
if (choices.length === 1) {
  const snapshot = await views.read(choices[0].id);
  console.log(snapshot.rows.actors);
}
```

An empty list means no public view is offered. A failed request means the
source is unavailable. Choose explicitly among multiple views. Discard the
old frame on failure, disconnect or selection change. Replace the whole
frame on each successful read, including missing rows. IDs, ticks and integer
state values travel as strings. Each frame covers only the approved fields.

The author declares a dedicated role with an empty capability list. The
operator pairs that role and its owning bundle with an explicit scope in
the world's `SPELLKAVE_PUBLIC_READERS` configuration. Each entry supplies
a public ID, exact graph IDs (or `["*"]` including future graphs), actor
and clock switches and exact Public state IDs for actor bodies. For example,
the following configuration requires a matching role in bundle `garden`.

```json
[{"id":"north","bundle":"garden","role":"garden/visitor","graphs":["garden/north"],"actors":true,"states":["garden/water"],"clock":false}]
```

Anyone can request every offered view, including its scope metadata.
The ID selects a view and grants no game authority. Withdrawing the entry
or removing the role closes future reads. Previously downloaded public data
cannot be recalled. No successful hosted walkthrough is implied.

## Find the shipped contracts

Start with `sk help docs`, then `sk docs --query spectator` or
`sk docs --query "read only observer"`. Open this page with
`sk docs reading-a-world --full`. In a connector that offers
`spellkave_docs`, use `query: "spectator"`, then
`doc: "reading-a-world", full: true`. Browser/package consumers can read
the same corpus through `@spellkave/author-tools/docs`.

Use these document IDs without a checkout. Underscores in world API names
become hyphens in document IDs; search also accepts the API spelling.

| Question | Shipped document ID |
| --- | --- |
| May this connection enter the hosted world? | `client/reference/tables/world-identity-policy` |
| Which bodies have visible positions? | `client/reference/views/actor-spatial-location` |
| Which state values are delivered? | `client/reference/views/object-state` |
| How does a bounded role become authority? | `roles`, `dm-oversight` |
| What does an authored reader cover? | `reading-a-world` |
| Can this identity claim a player seat? | `playable-seats`, `client/identity-and-seats`, `client/reference/reducers/r-claim-actor` |

## Admission comes before visibility

A public website is not an anonymous world connection. The persistent
[`world_identity_policy`](../../../docs/server/client/reference/tables/world_identity_policy.md)
row says whether hosted admission applies. Hosted mode requires trusted
external tokens except for the publisher and explicitly admitted services.
An observation role does not bypass this gate. A no-login UI therefore needs
an already authorized delivery design; these docs do not establish one or
instruct you to change issuer trust, account access or world policy.

After admission, reads still depend on the caller's bodies and grants.
[`actor_spatial_location`](../../../docs/server/client/reference/views/actor_spatial_location.md)
returns no rows for a caller that directly controls no body. It otherwise
includes controlled bodies, grant-reached entities, eligible session peers and
co-located entities with stored positions. A visible position does not grant
control. Operator status alone does not widen this view.

[`object_state`](../../../docs/server/client/reference/views/object_state.md)
has its own rules. Public state on actor bodies is scoped by ownership,
read reach, location, sessions and explicit exceptions; `Public` does not mean
all actor state reaches every visitor. Public/Local state owned by no actor
body has a broader delivery rule. Hidden, Internal and Discoverable state
have separate scope and depth requirements. The state view explicitly gives
the operator, assigned owner and a caller controlling an unexpired
`frontier.apply_manifest` body all Public/Local state; the position view gives
the operator no extra access. Prefer each exact view contract when a broad
visibility overview leaves this distinction unclear. Do not infer one view's
coverage from another view's rows.

## Author bounded sight

[Roles](../../spellkave-world-manifest/docs/roles.md) define merged capabilities;
a definition alone grants nothing. An admitted, realised binding creates a
separate placeless presence with derived grants. Inert, expired or out-of-scope
bindings do not prove live sight. Inspect the intended binding and its merged
capabilities through the shipped role/binding explanation route; retain its
scope, expiry and realised/inert status.

The public [DM oversight example](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-world-manifest/docs/examples/dm-oversight.md)
demonstrates a grant on an ordinary body for one named place graph.
It does not demonstrate role-binding admission or a read-only role. The
[oversight concept](../../spellkave-world-manifest/docs/dm-oversight.md) explains
that distinction. For an observation role, select only the required read
capabilities; the documented DM role also contains mutation and steering
capabilities and is not a read-only substitute.

A place-graph extent names spatial membership, including documented child
graph behavior. A bundle identifies authored content, not a spatial boundary.
Two graphs in one bundle need their own intended coverage; one graph can
contain objects from several bundles. Do not substitute `bundle_id` for
`extent_ref`, and keep watch capabilities out of action/affordance requirements
so an extent grant does not acquire action reach.

## Show the coverage you actually have

Role-scoped [authored reads](#authored-instance-reader) report admitted bindings,
scopes, projection/tick information and per-kind coverage. Authored reads bound entry points to
`authored_entities_only`; bundle inventory does not enumerate every runtime
spawn or player. Position views, state views and authored inventories are
different inputs, not interchangeable world snapshots.

These are public illustrative cases, not observations of a connected world:

| Example input | Honest browser presentation | Unsupported conclusion |
| --- | --- | --- |
| No directly controlled body; position view returns no rows | Position coverage unavailable for this caller | The world contains zero actors |
| Oversight of graph `garden/north`, with another graph `garden/south` in the same bundle | North observed; South outside the declared extent | The whole bundle is visible |
| Complete authored listing, with runtime spawns outside that listing's contract | Authored objects listed; runtime population not established | The listing is every current object |
| Masked or incomplete resource coverage | Value unknown or partial; keep the coverage label | Missing resource equals zero |
| A delivered row has no renderer, or a read fails | Unrendered entry or unavailable source, respectively | Nothing exists there |

Track source availability, admitted scope, completeness and rendering coverage
separately. An empty complete result establishes absence only within its stated
scope. Preserve missing/unavailable, partial and unrendered states instead of
turning them into an empty map. A stale last-known view must retain its age and
source status; it is not evidence of fresh world state.

## Check action and seat limits separately

Removing buttons does not revoke reducers. Review all merged role capabilities,
other bindings of the same identity, controlled bodies, token seat pins and
world content that could admit actions. Read reach is not a proof of mutation
denial. Record the permitted observation and a specific operation that must be
refused for the intended identity. Verification requires an authorized test of
that exact operation and refusal, not a role name or a successful validation.

[Seat discovery](playable-seats.md) and the
[claim reducer](../../../docs/server/client/reference/reducers/r_claim_actor.md)
state separate eligibility rules: current playability (the literal tag srd.player_character),
identity/token admission, seat pin, occupancy, limits and presence/binding-subject
restrictions. An identity with an observation role is not thereby forbidden
from claiming some other eligible seat. Presence bodies themselves are not
player seats. A seat listing proves neither a successful claim nor universal
claim denial. Do not claim a seat merely to test an observer display.

For browser development, use only the authorized caller's connection and
caller-admitted readers. Keep publisher/operator credentials out of browser
bundles. A token pin limits calls, not reads, and creates no binding by itself;
see [identity and seats](../../../docs/server/client/identity-and-seats.md).

## Verification limits

This page adds discovery and cross-references only. Offline corpus and adapter
checks can prove that the guide is findable and consistently served; they do
not prove hosted admission, visibility completeness, action refusal or a
no-login application. Independent replay of the released corpus remains pending
after merge. Record the released CLI, bindings and corpus revision during that
replay, and keep any connected-world proof separate and explicitly authorized.

## Authored instance reader

Files are read by `sk inspect`. The running world is read by `sk get` and
`sk describe`. Definitions and the workspace scratch are read by `sk query`.

The publisher uses a detached HTTP SQL snapshot of raw tables. It reads each
table separately, so the snapshot is not atomic across the world. Ordinary views
remain caller-scoped. A non-publisher with binding-held
`frontier.read_hidden` or `frontier.read_internal` uses an isolated snapshot of
server-admitted authoring views. The snapshot rechecks current grants and scope;
a write capability alone does not grant this read. Neither path calls the
manifest export.

| You want | Run |
|---|---|
| Authored instance rows of one kind | `sk get <kind> [key]` (compact listings; keyed get returns the whole admitted row) |
| One placed entity, admitted place or containment chain and belonging | `sk describe <key>` |
| Definitions / workspace | `sk query --source live` |
| Files | `sk inspect` |

The supported instance kinds are `entities`, `actors`,
`actor_spatial_locations`, `actor_capabilities`, `actor_equipment_slots`,
`entity_containment`, `entity_tag` and `object_state`. `object_state` listings
keep `value_int`/`value_bool`. Unsupported kinds return a usage error.

Binding-backed u64 entity `quantity` values are exact decimal strings in
package results, CLI JSONL and MCP text/structured content, including
`"18446744073709551615"` (maximum u64). Keyed `get` and `describe` include
quantity; compact entity listings include it when selected with
`--fields entity_key,quantity` (MCP: `fields: ["entity_key", "quantity"]`).
Do not convert these strings to JavaScript `Number` when exact digits matter;
use `BigInt` for integer arithmetic. Existing numeric snapshot values and the
missing-quantity default of `1` remain numeric. This display representation is
separate from manifest integer fields, which retain their schema types.

Keys retain `{bundle_id}:{entity_key}` in private storage. Publisher reads use
`raw_manifest_authored_entity` through HTTP SQL; scoped authoring reads use
`authoring_manifest_authored_entity`. Gameplay uses
`manifest_authored_entity` with complete version-1 coverage.
Answers emit the stripped `entity_key`. Omit `--bundle` when that key is unique
within admitted rows; ambiguity reports admitted bundles only. A token that is
one entity's key and another admitted entity's numeric id is refused as usage.
Use an unambiguous authored key or numeric id. An inaccessible scoped key and
an absent key both return `not_found_in_scope`; missing view support or revoked
read authority returns `reader_unavailable` with a nonzero CLI exit.

Scoped answers include `source`: caller/world identity, connection and source
epochs, transaction tick, projection version, admitted binding IDs/read depths,
bundle scopes and coverage per kind. Coverage distinguishes complete, masked,
incomplete and outside-read-scope observations. Empty complete results certify
absence within admitted scope; masked or incomplete observations do not.
Enumeration examines at most 10,000 subjects/rows with one overflow sentinel.
Source epochs change when observations change even while the world tick is
paused. Snapshots are detached and immutable; each read retires the previous
subscription group before collecting the next transaction-complete group.

The `authored_entities_only` label bounds listings and keyed entry points.
Relationships need both endpoints admitted. An outside containment endpoint
ends a scoped chain with `outside_read_scope`, without exposing its label or
identity. Runtime instance tags, including tags on unauthored spawned objects,
use the separate caller-admitted gameplay membership view. They are not added
to authored comparison. Definition tags remain public vocabulary.

`sk apply -k` (with or without `--dry-run`) and the shared MCP applyset tool currently
require the exact publisher's baseline access. Other callers receive the typed
`baseline_unavailable` refusal before baseline subscription or enqueue, including
with `--force` or a new logical root. This temporarily removes the non-publisher
HTTP and local stdio MCP diff/apply workflow. Binding-only direct deltas and
scoped `get`/`describe` retain their independent admission lanes. Regional
comparable baseline delivery is not available yet.

Publisher comparison reads the root, parts and comparable hashes together through
one required operator-view subscription. Missing secure views return
`reader_unavailable`; there is no fallback to public storage or optional hashes.
The server checks generation and current extent admission at commit. Runtime
changes can still race an optimistic comparison.

Local installed CLI and migration evidence: the role-scoped proof (internal record, not in this repository).
Hosted MCP transport and the complete exploration journey are not covered by
this evidence. The publisher loft-chest example remains in
`sandbox/apply-loop/README.md`; its full dependency closure is broader than a
regional read.

The root, parts, comparable hashes and authored mapping bases are private.
Private applyset baselines close this historical channel; refusal receipts,
runtime-event satellites, validator audit and digest classification remain
open. Complete authored-metadata
secrecy is not claimed. Hosted activation and scoped-reader backfills remain release work.

## Describe rows already received in a browser

Pass one detached frame to `describeVisibleRows` from
`@spellkave/author-tools/visible-rows`. Each entry has a unique caller key, a family
such as `actors` or `place_nodes`, and a row with snake_case API fields.
Keep 64-bit identifiers as bigint or exact decimal strings.

```ts
import { describeVisibleRows } from "@spellkave/author-tools/visible-rows";

const { subjects, relations } = describeVisibleRows([
  { key: "pilot", kind: "actors", row: { name: "Pilot", current_body: 42n } },
  { key: "ship", kind: "entities", row: { entity_id: 42n, name: "Kite" } },
]);
// The body relation connects pilot to ship. Each subject retains its entry.
```

Replace the result on each update. Unknown families remain in `records`.
An actor's place needs a matching spatial location and a visible node.
Missing or ambiguous targets produce no link. This local formatting helper
does no I/O and adds no CLI command or MCP operation. Keep reporting the
subscription coverage separately. A link cannot prove admission, read-only
authority or world-wide visibility.

For an anonymous public response, use `projectPublicFrame(frame, db)` from
`@spellkave/world-client`. It returns map references, clock readings and
coverage for every returned family, including empty ones. Pass
`result.world.entries` to `describeVisibleRows` to browse the original fields
even for new families. The world determines what the reader receives.
