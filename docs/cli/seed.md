---
title: "Seed a running world: sk seed"
summary: "Load compiled manifest bundles into a running world with sk seed."
kind: guide
audience: [author]
quality: unverified
tags: [cli]
---

# Seed a running world: `sk seed`

`sk seed` loads compiled world manifests into a running world module. Use it
to fill a fresh world with a ruleset and an adventure, or to add one more
bundle to a world that already has content.

```sh
sk seed <root>... [--tolerate-applied] [--replace] [--dry-run]
```

A **root** is a manifest file, or a directory that contains `manifest.toml`.
The command reads the root and every file its `[[include]]` entries name,
joins them into one TOML document and sends that document as one
whole-manifest apply.

## Example: a ruleset and an adventure

The public [sk-content](https://github.com/b4mad-technologies/sk-content)
repository lists the available rulesets and adventures in its README, with
current entry points and dependencies. Choose roots from that list. With a
world module running locally and that repository checked out beside you:

```sh
export SPELLKAVE_URL=http://127.0.0.1:3000
export SPELLKAVE_DB=my-world

# Check what would be sent. Connects to nothing.
sk seed --dry-run \
  sk-content/packages/spellkave-srd-cc/fixtures \
  <shared-content-root> \
  <adventure-root>

# Send it.
sk seed \
  sk-content/packages/spellkave-srd-cc/fixtures \
  <shared-content-root> \
  <adventure-root>
```

## A seed replaces the bundle

A seed root names bundles in its `[[bundles]]` rows and in the `bundle_id` of
its other rows. For each of those bundles the world first deletes what the
bundle holds (entities such as players, npcs and items, but also its
definitions, templates, tags and metadata), then writes the root's rows. A
root that lists only a few entities would delete all the others.

So before it sends a root, `sk seed` reads which entities the world holds for
those bundles. If an entity is missing from the root's `[[entities]]` rows
for the same bundle, it refuses the root and sends nothing for it. The record
names the bundle, how many entities would be lost and the first few of them.

- A first seed passes: the world holds nothing for the bundle yet.
- A re-seed that still lists every entity passes.
- `--replace` skips the check and seeds anyway, deleting what the root does
  not list.

Reading the entities needs the identity that published the module. If the
check cannot run (another identity, or the read fails), `sk seed` refuses the
root and says why; use `--replace` to seed without the check. A world URL with
a path, such as `https://host/tenant/`, cannot be checked, so a root that names
a bundle is refused there unless you pass `--replace`. `--dry-run` connects to
nothing, so the check does not run there.

The check has limits:

- It compares entities only. Definitions, tags and templates that a partial
  root lacks are still removed. Seed the full root to get them back.
- Another writer that changes the world between the check and the apply is
  not caught.
- A byte-identical re-seed of a bundle that has gained entities since it was
  seeded is refused, although the world would only report it as already
  applied. Use `--replace --tolerate-applied`.
- A root whose profile adds to a bundle instead of replacing it may be
  refused. Use `--replace`.

## Order

Roots are applied **in the order given**. Name dependencies first: the
ruleset, then shared content, then the adventure. `sk seed` does not read
`depends_on` and does not reorder roots.

## Which world, and as whom

`sk seed` uses the author connection, the same one as `sk --live`
and `sk apply -k`:

1. `--profile <name>`,
2. else `SPELLKAVE_URL` and `SPELLKAVE_DB` from the environment,
3. else the current context (`sk config use-context <name>`).

`sk config view` shows which one wins and why. The credential comes from the
profile, from `SPELLKAVE_CONNECT_TOKEN`, or from the local client
configuration for that URL and database. The command never prints it.

The identity of that connection must be allowed to apply a world manifest. On
a fresh local module this is the identity that published the module. The
server resolves the `$sender` macro in a manifest to this identity.

## Transport

The manifest travels over the websocket connection as one reducer call. The
HTTP call route is not used: its request body limit refuses a large ruleset
manifest with HTTP 413. The flattened SRD ruleset is about 11 MB.

The reducer only queues the apply. `sk seed` then waits until the world
reports the result: a new sealed manifest digest (success) or a failure
outcome with its `MF-*` code (refusal). A large ruleset can take a while.

## Flags

| Flag | Effect |
| --- | --- |
| `--dry-run` | Read and flatten every root, print size and SHA-256, connect to nothing. |
| `--tolerate-applied` | A root the world has already sealed counts as success. Use it to rerun a sequence after one root failed. |
| `--replace` | Skip the check that refuses a root which would delete entities. The root replaces its bundles as sent. |

## What you get back

One `seed_root` record for each root that was tried, then one `seed_result`
record (`--format json` for scripts). The run stops at the first refused
root, so later roots get no record; `roots` in `seed_result` counts every
root that was asked for.

```json output
{"kind":"seed_root","root":"rules","includes":12,"bytes":48211,"sha256":"…","status":"applied","digest":"…"}
{"kind":"seed_result","ok":true,"db":"my-world","roots":1,"applied":1,"already_applied":0}
```

- `status` is `planned` (dry run), `applied`, `already_applied` or `failed`.
- `sha256` is the hash of the root's flattened text, whether or not it was
  sent. `digest` is the seal the
  server reports. They can differ: the server resolves macros and renders the
  manifest again before it seals.
- A `failed` record carries the server's `detail` and, when the server
  recorded one, its `code`.
- A root that `sk seed` refused before sending is also `failed`, with code
  `seed_entities_missing` (it would delete entities) or
  `seed_loss_check_unavailable` (the check could not run).

| Exit | Meaning |
| --- | --- |
| 0 | Every root was applied (or tolerated as already applied). |
| 2 | A root was refused, by the server or by the entity check. Earlier roots stay applied; later roots were not sent. |
| 1 | Usage error, unreadable root, missing include, or connection failure. |

All roots are read before the first one is sent. An unreadable root or a
missing include file stops the run with nothing applied.

`sk seed` sends what is on disk and does not validate it first. To check a
bundle offline, run `sk validate <root> --bundle --dep <dependency>...`.

## `sk seed` or `sk apply -k`?

- `sk seed` is the first load: whole manifests, in order. Each root replaces
  its bundles; the only comparison with the world is the check that refuses a
  root which would delete entities. It records no applyset memory.
- `sk apply -k <root>` is the maintained path for content you keep editing: it
  compares the root with the world, applies the difference and remembers what
  the applyset owns, so a later apply can prune removed rows.

## World API epoch

This SDK uses `@spellkave/bindings` **4.5.0**, describing world API **epoch 4**.
When upgrading from before server 4.0.0, use a fresh world and reapply manifests. Event details are
caller-scoped views with unchanged subscription names and payload columns; a
detail is available only while its header is admitted in `world_event`.
Before opening the websocket, the SDK checks the served module against its
binding contract. A missing required table or reducer, or a changed row or
argument shape, stops the connection with a binding drift or shape error before
anything is sent. Matching the epoch alone does not prove a content bundle's
runtime behaviour.

## Live proof — 2026-12-14

Verified locally with npm CLI **0.4.1** (its pinned bindings **3.3.3**),
server release **3.3.4**, SpacetimeDB **2.16.3**, and Node **24.22.1**.
This proof covers world API **epoch 3** only; it has not verified epoch 4.
The epoch-2 procedure is obsolete.
The CLI, plugin, configuration, credentials and world state used a fresh
temporary root. The packed world plugin started and published the release
modules without a source checkout or Cargo.

Using sk-content revision `2741470bf451a24d7a31da791f2f5eac7a07439e`,
`sk --profile <author-profile> --format json seed` applied these roots in order
over websocket, without `--replace`:

| Root under `<content>` | Bytes sent | Sealed digest |
| --- | --- | --- |
| `packages/spellkave-srd-cc/fixtures` | 12684244 | 1b853c76a04325b66249d0c5bf8af81cc2c4dd486e8244a543b337e033f72aaa |
| `packages/spellkave-srd-cc/fixtures/dm` | 871910 | a199a15bb3df615a2416278fb518fa58c829741b876a16a88dc34b43981c286a |
| `packages/spellkave-adventure-kavemouth/fixtures/adventure.manifest.toml` | 684029 | 8ee072d1e5a983c51a4843f612ba1b535ebf3be6bce52ff17a5d5c90823dcdf5 |

All three `seed_root` records reported `applied`; `seed_result` reported
`ok: true`, `roots: 3`, `applied: 3`, `already_applied: 0`, and exit status was 0.
Authenticated local publisher SQL readback with
`SELECT * FROM manifest_apply_digest` returned exactly the three seals above.
`SELECT COUNT(*) AS actor_count FROM actor` returned **79**, up from **0** before
seeding. The SRD and Shared DM seals matched their sent SHA-256 values;
Kavemouth's seal differed after macro resolution. The world was stopped through
the plugin after verification and the temporary root removed.
