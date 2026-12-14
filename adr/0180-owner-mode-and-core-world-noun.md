---
title: "ADR: Owner mode and the core sk world noun"
summary: "Let a world owner author and reset a hosted world through public sk."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR: Owner mode and the core `sk world` noun

**Status:** Accepted (owner, 2026-12-14)
**Date:** 2026-12-14
**Relates to:** [ADR-0144](0144-sk-command-structure.md) (`sk` command structure);
ADR-0178 and ADR-0179 (sk-server)

## Context

ADR-0179 (sk-server) adds a world owner: an identity with publisher-level
authoring rights in one hosted world, and an in-place reset. Public
tutorials use hosted worlds only, and the developer uses
public `sk`.

Today `sk world` is the root group of the private plugin
`@spellkave/world-node` (local lifecycle verbs). A core command cannot share
a plugin's root group (`packages/spellkave-cli/src/plugins.ts`,
`checkRootCollisions`). Authoring without a presence needs
`--local-publisher`, which requires a loopback URL and `readsAsPublisher`
(`packages/spellkave-host/src/pi-tools/local-publisher.ts`).

## Decision

1. **`sk world` is a core noun.** Verbs:
   - `sk world add <database> [--profile <name>]`: writes a profile with the
     hosted URL of the login's audience and the database, using the current
     `sk login` credential; connects once and reports whether the caller is
     world admin. The profile name defaults to the database name;
     `--profile` overrides it. An existing profile of that name pointing to
     another URL or database is refused, not overwritten.
   - `sk world list`: lists profiles and, for each reachable world, whether
     the caller is its owner, publisher or neither.
   - `sk world reset <profile> --confirm <database>`: checks the
     confirmation against the profile's database and calls
     `r_reset_world()`. Works on local and hosted worlds.
   There is no `create` or `delete`; asked for them on a hosted profile,
   `sk` says that the operator creates and deletes hosted worlds.
2. **The local lifecycle moves.** world-node mounts its local lifecycle
   verbs under `sk node`. This is a coordinated change with sk-server.
3. **Owner mode.** `sk agent dm <profile> --owner` unlocks the same author
   roster as publisher mode when the world reports the caller as world
   admin (publisher or owner; ADR-0179 D-2). It needs no loopback check,
   because the right is decided by the world, not by a token on disk.
   `--local-publisher` stays as an alias of `--owner` for one release and
   is then removed.
4. **Client reads.** The world client exposes `readsAsWorldAdmin` from the
   `world_owner` view and the publisher check; `readsAsPublisher` keeps its
   meaning.
5. **Refusals** name the next step: sign in, ask the operator for the exact
   name, "you do not own this world", "the reset did not fit in one
   transaction; nothing was changed".

## Consequences

Local and hosted worlds share `sk world list` and `sk world reset`. A world
owner authors on a hosted world with public `sk` and an `sk login` identity, with
no credential file from the operator. Maintainers relearn the local verbs
under `sk node`. One flag is retired.
