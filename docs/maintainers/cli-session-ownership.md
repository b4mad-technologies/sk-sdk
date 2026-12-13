---
title: "CLI author and seed session ownership"
summary: "Explain connection and actor ownership for CLI author and seed commands."
kind: concept
audience: [maintainer]
quality: unverified
tags: [cli]
---

# CLI author and seed session ownership

Live AUTHOR commands, vocabulary inspection and `sk seed` open an authenticated
actorless binding through `openWorldBinding`. They attach no actor and require
no seat. CLI profile/environment/context and credential precedence stay in the
CLI; a missing or expired credential fails before any world connection. Offline
workspace commands and seed dry runs do not connect.

One invocation owns its binding. Session checks the actual SDK handshake identity,
awaits initial hydration and closes on transport/subscription loss. Reader
manifests remain specific to vocabulary, AUTHOR or seed use. Public port access
checks the binding generation and lifetime, preserving synchronous read methods;
pending operations cannot publish results after close. Root close remains usable
after expiry and is idempotent. Scope/exploration child subscriptions are disposed
when their parent ends. No bookkeeping actor identity is supplied.

Publisher HTTP SQL construction is shared with the map projector. It uses the
SDK publisher flag and exchanged token, with the original explicit credential
as fallback, matching PR #37. Every query checks authority before and after the
HTTP read, and its fetch is cancelled with the owner. Cached publisher inspection
also checks the current publisher flag before consumption. Optional inspection
failure still leaves unrelated AUTHOR operations available. Private tables are
never subscribed.

Manifest apply observation uses the owner's update stream and guarded handles.
Expiry/close wakes and rejects the observer and clears its watchdog/listeners;
it does not leave a 15-minute polling wait behind. An operation is never retried
because its lease expired. The seed adapter over an already-owned connection
remains available; its production connector always supplies the session lifetime.

The CLI delegates delta apply, whole-manifest seed apply, manifest observation/export
and actor identity disclosure to session ports. Its SDK imports are limited to an
explicit profile, credential and path symbol list, enforced for both CLI and MCP
production sources by `schema:check`. Tests may still use SDK fixtures. MCP seat
claims receive `SeatClaimRefusedError` with the server refusal code from session;
transport failures stay uncertain and the gateway still re-probes before refusing.

The seed adapter is now exported by `@spellkave/host` rather than the private
CLI package. Session owns the reducer call and observed verdict as well as the
production connector's lifetime. CLI help, output messages and exit codes retain
their existing contract.

## Behaviour change

JWT credentials stop the command at their expiry. Native credentials without
`exp` use the existing one-hour local-host lease, now enforced for the command's
whole connection lifetime. A pending AUTHOR apply or seed reports exactly:

```text
Credential lease expired; reconnect and inspect the world before retrying.
```

The CLI reports an infrastructure failure (exit 1). A write dispatched before
expiry may already have applied even when its acknowledgement is lost; inspect
authoritative state before retrying. Transport/subscription failure closes the
binding too, with the existing `Session is closed` failure. There is no automatic
credential refresh or mutation replay. A new invocation resolves credentials anew.

The owner chose the simple in-process form on 2026-12-08. Gateway channels and
PLAYER daemons remain separate session owners by design. That completes the
connection-ownership series; a possible later unified broker/atomic refresh
handoff is optional P4 work and requires a new owner decision.

Tests use contract-derived snapshotDbFromRows fixtures, injected transport/SQL
ports and the real offline manifest observer. Live/local-node tests and SDK
fixture tests are unchanged and not run. Real server authentication, subscription
ordering and long-running apply interoperability are **not verified** here.
