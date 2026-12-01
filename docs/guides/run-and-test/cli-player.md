# Play through a CLI session

For player and NPC client developers using the CLI. Use this guide to run
connected player commands and manage the session daemon, the background
process that holds the connection. Start with `sk` and a usable world and
actor binding.

## PLAYER: the connected session daemon

Every PLAYER tool call dispatches through a **binding-keyed background
daemon** (`@spellkave/session`), not a connection `sk` itself holds:

1. `sk` resolves the `(url, db, identity, actor)` binding this invocation
   needs (see [connection resolution](cli-connection.md#player-connection-resolution)).
2. `sk` calls `ensureDaemon(binding)`: attach to the ONE daemon already
   listening for that exact binding, or spawn one if none is. A stale
   socket file (a crashed daemon's leftover) is detected and unlinked
   before respawning.
3. `sk` sends one `invoke` frame over the daemon's unix socket, reads the
   one response frame, and disconnects. The **daemon** keeps the live
   SpacetimeDB session open — `sk` itself never does, so a shell script
   calling `sk scene`, then `sk move ...`, then `sk scene` again reuses
   one live session across three separate `sk` invocations instead of
   reconnecting each time. The daemon also holds **one** `WorldEventBuilder` for that whole lifetime (never recreated per
   invoke) and piggybacks any pending world-push events
   (hits taken/dealt, XP gained, turn transitions, speech heard) on the
   invoke response. `sk` prints each as its own JSONL line (`kind: "push"`)
   after the `tool_result`.

The daemon persists past the `sk` invocation that spawned it: an idle
timeout (10 minutes by default) shuts it down when nothing has dispatched
through it for that long, or `sk session stop` shuts it down explicitly.

`identity` in the binding is a **SHA-256 hash of the resolved token**, never
the raw token — the daemon echoes its own binding verbatim in `hello`/
`status` responses, so the binding itself must stay safe to hand back over
the socket.

### `sk session list` / `sk session stop` / `sk events --drain`

```bash
sk session list                     # one record per known socket
sk session stop                     # stop the daemon THIS invocation's binding resolves to
sk session stop <hash>              # stop the daemon named by sk session list's own `hash` field
sk session stop --all               # stop every daemon this host knows about
sk events --drain                   # drain pending world-push events without running a PLAYER tool
```

`sk session list` connect-probes every socket under the daemon runtime
directory (`$XDG_RUNTIME_DIR/spellkave/`, or `~/.spellkave/run/` when
`XDG_RUNTIME_DIR` is unset) and reports a `status` frame for each live one —
including `observability.mode`, so ambient observability config is visible
without inspecting environment variables (see Observability below). A
socket file with nobody listening reports `status: "stale"` rather than
erroring; that is a reportable state, not a failure.

`sk session stop` with no selector stops the ONE daemon the **current**
global options (`--actor`/`--profile`/the env chain) would themselves
attach to — so `sk --actor hero-1 session stop` stops exactly the daemon
`sk --actor hero-1 scene` would have used.

## Observability

The PLAYER session daemon emits `agent-run-events/v1` events for its own
lifetime — one run per daemon session (spawn through shutdown or idle
timeout), one `tool_call` event per dispatched `invoke` frame — plus
reducer-attempt tracing.
Controlled entirely by `$SPELLKAVE_RUN_EVENTS` (see the [environment table](cli-connection.md#environment-variables-reference));
`sk session list`'s `status` frame reports the active mode for a running
daemon, so ambient observability configuration is never invisible.

AUTHOR-side `sk` invocations (offline or `--live`) are not actor runs and
emit no run events — the observability surface here is specifically the
PLAYER session daemon's lifetime.
