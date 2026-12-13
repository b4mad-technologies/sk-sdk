---
title: "World compatibility"
summary: "Understand bindings compatibility and authenticated caller authority."
kind: concept
audience: [developer]
quality: unverified
tags: [compatibility]
---

# World compatibility

The SDK uses generated `@spellkave/bindings` for the world's tables, views,
and reducers. Hosts open authenticated world connections through
`@spellkave/host`; binding compatibility and caller authority are separate
requirements.

1. Read [Bindings versions](../reference/bindings.md) for the package declarations,
   lockfile resolutions, and binding names used by this checkout.
2. In a consuming workspace, inspect its installed dependency tree with
   `pnpm why @spellkave/bindings`. Its lockfile can resolve different bindings.
3. Ask the world operator which deployed world matches those bindings and which
   credentials, bodies and scopes your integration may use.

Readers accept the current typed binding rows. Use `@spellkave/world-client/snapshot`
for the snapshot core and `@spellkave/world-client/testing` for typed offline fixtures;
readers do not accept a recording envelope. See the
[SDK guide](typescript-sdk.md#lightweight-subpaths-no-live-connection) for the
snapshot import paths and the [test helpers guide](live-test-kit.md) for test setup.
