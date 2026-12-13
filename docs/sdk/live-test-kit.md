---
title: "@spellkave/live-test-kit"
summary: "Use test connections, prefixed scenes and before-and-after world assertions."
kind: guide
audience: [developer]
quality: unverified
tags: [testing]
---

# @spellkave/live-test-kit

Test helpers for TypeScript clients that exercise the Spellkave world API.
Use `connectTestWorld` for test connections, `scene` for prefixed test data,
and the helpers in `patterns.ts` to record before-and-after state.

```ts
import { connectTestWorld, scene, syncConnection } from "@spellkave/live-test-kit";
```

Run the offline tests with `pnpm --filter @spellkave/live-test-kit test`. They
use injected transports and file fixtures. The live-test-kit package depends on
the SDK and the world bindings.

A live consumer supplies a disposable world, its credentials, and its own
manifests. Set `SPELLKAVE_URL` and `SPELLKAVE_DB` for the connection.
`ensureWorldAuthority` accepts a `manifestPath` option or reads
`SPELLKAVE_TEST_AUTHORITY_MANIFEST`. Scope the manifest and publisher
credential to the disposable test world.

`syncConnection` needs a provider-supplied test barrier. It rejects when
that facility is unavailable. Run scenarios that need a barrier or
deterministic test randomness through the server's integration harness.

CI and the default `pnpm test` do not set `SPELLKAVE_LOCAL_NODE`; live and local-node tests stay skipped unless explicitly opted in with `SPELLKAVE_LOCAL_NODE=1`.
