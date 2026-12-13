---
title: "Writing operations and plugins"
summary: "Define typed operations and expose them through CLI plugins."
kind: guide
audience: [developer]
quality: unverified
tags: [plugins]
---

# Writing operations and plugins

An operation is a library function with TypeBox parameters and a typed outcome.
It has no output sink and returns no exit status. The base operation subpath
imports only TypeBox; roster vocabulary stays in the runtime adapter.

This example is checked by `pnpm docs:check`. Direct imports and a CLI plugin
use the same function. The default rejection-code type is never.

```ts
import { Type } from "typebox";
import { defineOperation, type OperationContext, type OperationConfigKey } from "@spellkave/tool-contracts/operation";
import { createNodeOperationHost, defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";

export const greeting = defineOperation({
  world: "none",
  name: "hello",
  description: "Return a greeting",
  parameters: Type.Object({ name: Type.String() }, { additionalProperties: false }),
  async run(params) {
    // params.name is inferred as string; no rejection vocabulary was declared.
    return { kind: "ok" as const, value: { greeting: `Hello ${params.name}` } };
  },
});

export async function greetDirectly() {
  const context: OperationContext = {
    host: createNodeOperationHost(process.env, process.cwd()),
    signal: new AbortController().signal,
    config: {},
  };
  const result = await greeting.run({ name: "Ada" }, context);
  if (result.kind === "ok") return result.value.greeting;
  throw new Error(result.message);
}

const configKeys: readonly OperationConfigKey[] = [{
  name: "example.salutation",
  description: "Preferred salutation",
  schema: Type.String({ minLength: 1 }),
}];

export default definePlugin({
  package: "example-operation-plugin",
  configKeys,
  root: defineGroup({
    name: "example",
    description: "Example commands",
    children: [operationVerb(greeting, { positionals: ["name"] })],
  }),
});
```

Install the plugin beside the manifest named by SPELLKAVE_PLUGIN_MANIFEST and
list its package and group in that manifest's sk.plugins array. Resolution starts
at the manifest's directory, including outside the workspace. The example mounts
at `sk example hello Ada`. The CLI validates plugin configuration declarations
before invocation and passes effective values with their provenance.

OperationOutcome discriminates success with a typed value from rejection with a
closed code and message. A rejections tuple declares the runtime vocabulary and
infers its closed code type; an omitted tuple defaults to never. Returned codes
outside that tuple throw TypeError as a programmer error:

```ts
import { Type } from "typebox";
import { defineOperation } from "@spellkave/tool-contracts/operation";
const parameters = Type.Object({});
export const start = defineOperation({
  world: "none", name: "start", description: "Start a world", parameters,
  rejections: ["world_exists"] as const,
  async run() { return { kind: "rejected", code: "world_exists", message: "Already exists" }; },
});
```

Throw ToolArgumentValidationError for usage, ToolCapabilityUnavailableError for
missing ports, and OperationError for configuration, connection, filesystem,
process or cancellation failures. The CLI maps every typed thrown error to 1;
only a returned rejection maps to 2. Error records keep kind, scope, command,
message, argument issues and the failure reason. Scope is usage or infra.
Custom `renderError` callbacks receive the typed error, context and canonical
error record after classification. Rendering does not select the exit status;
existing callbacks that accept only the error and context remain valid.

Use `isOperationError(value)` and `isToolArgumentValidationError(value)` from
`@spellkave/tool-contracts/operation` to classify caught errors in plugins. These
are the supported guards when the CLI and plugin load separate package copies;
they validate a global symbol brand and the fields their types promise. For
example, retry only when `isOperationError(error) && error.reason === "connection"`.
The base classes also support `instanceof` across copies; subclasses keep normal
prototype semantics. Symbol brands stay in memory and do not survive JSON
serialization; they are not a security boundary.
Unexpected programmer exceptions propagate.

Success is exit 0 even with advisory findings. Set the adapter's failOnFindings
option to opt into exit 3. Default rendering produces an operation_result record
containing the operation name and outcome; a render option customizes presentation
through OutputSink. OperationProgress is a separate transient event; it is never
a result finding. The CLI forwards each progress message immediately through
OutputSink.err in human, jsonl and toon formats; stdout contains only final records.
An injected context progress callback also receives each event.

OperationContext supplies host, signal and configuration. Process execution is
asynchronous and cancellable. Direct callers supply their own AbortSignal;
the CLI adapter owns an AbortController wired to SIGINT. World none grants
no connection access. Per-call and session operations receive already-open
host-owned grants; metadata includes only url, db and profile, without credentials.
Operations never connect themselves. The CLI adapter accepts all three world
needs; profile provisioning uses the same invocation and acquisition runner.

operationFromTool in `@spellkave/tool-contracts/runtime` wraps existing roster
bodies. Supply world need, ports, call ID and an explicit RosterOperationOutcome
projector. That type alone carries player codes and server provenance. Its
rejected arm requires `result: V`, retaining the complete original tool result;
its success arm keeps `value: V`. Its code
list reuses the existing HOST_CODES value set plus rejected/unobserved; runtime
validation checks that list while server provenance fields pass through. The adapter
lowers world need into bindTool's existing requiredCapabilities gate and preserves
other capability checks and result coordination. PLAYER tools require session;
AUTHOR tools use none locally or per-call against a live target. Do not infer
rejection from prose. Long-running services use start/status/stop; watch calls use
progress and abort. Supervised/self-restarting services are not covered yet.

## Management operation ports

Operation bodies import no `node:` modules or `child_process`; use `ctx.host`
for every side effect. `SkContext.host` and `CliExtras.host` use `OperationHost`;
`operationVerb` and the profile runner pass the supplied host through unchanged.
Use `createNodeOperationHost(env, cwd)` for Node or
`createMemoryOperationHost({ files, effects })` from
`@spellkave/tool-contracts/operation/testing` for offline tests. A captured run
requires `{ signal }` and returns `Promise<OperationProcessResult>`; await it.
`OperationProcessResult` is exported by `@spellkave/tool-contracts/operation`.
The synchronous `HostDeps`, `RunResult` and `createNodeHost` exports have been
removed, with no aliases or synchronous process bridge.

`run` captures stdout/stderr until exit and kills its child on abort. Its optional
`env` replaces the whole child environment; omission uses the host environment.
`spawnDetached` has its own process group, appends stdout/stderr to the supplied
files and unrefs the child. It resolves with a pid after spawn, without waiting
for exit, and has no signal parameter. The operation owns subsequent cleanup.
Log directories must exist. `kill` accepts one positive pid and SIGTERM, SIGKILL
or 0 (existence probe); false means absent, while permission errors throw.
It never signals a process group. Pids can be reused: a pid file alone does not
establish ownership of a process in a later invocation.

### Interactive terminal processes

`runInteractive` is an optional port for programs that prompt on the user's
terminal, such as login and one-time-password flows. The Node host includes it
only when both stdin and stdout are TTYs at host creation. Capability is presence;
Pi and hosted sessions omit it. Use `requireInteractive(host, "operation name")`
from `@spellkave/tool-contracts/operation` to refuse with
`ToolCapabilityUnavailableError`, capability `tty`, when absent.

Call it with `(command, args, { signal, cwd?, env? })`. Stdio is inherited and
nothing is captured. `env` replaces the whole child environment; omission uses
the host environment. Abort sends SIGTERM, as for `run`. The promise waits for
child close and resolves with `{ exitCode: number | null, signal: string | null }`,
including nonzero exits, signal termination and cancellation; spawn failure rejects.
For offline tests, supply an `effects.runInteractive` handler to
`createMemoryOperationHost`; the port is absent by default. A mock handler can
record calls and return scripted exit/signal results.

### Other management ports

`sleep` rejects with reason aborted on cancellation. `http` accepts method,
headers, body, a required timeoutMs and signal. Every HTTP status is a result;
redirects are returned without following them. Timeout and transport errors
throw connection, cancellation throws aborted. The timeout covers the response
body. No credentials are managed by the host.

`writeFile` accepts mode and exclusive. Exclusive creation refuses collisions
without modifying existing contents. Mode applies only at creation; when given,
new parent directories use 0700. Writes fsync before closing. `rename` atomically
replaces a destination on the same filesystem; `remove` unlinks one file and
returns false if absent, never recursively deleting directories. `mkdir` creates
directories recursively with an optional creation mode. File errors throw
filesystem. These ports do not promise crash durability for directory entries.

This checked example starts a service, waits for readiness, then records its pid.
The caller supplies absolute paths and an endpoint belonging to that service.
A complete manager must also serialize starts and verify process identity before
stopping a service from a saved pid; those policies belong to the plugin.

```ts
import { Type } from "typebox";
import { defineOperation, isOperationError, OperationError } from "@spellkave/tool-contracts/operation";

export const startService = defineOperation({
  name: "start-service", description: "Launch and wait for readiness", world: "none",
  parameters: Type.Object({
    command: Type.String(), args: Type.Array(Type.String()),
    stdout: Type.String(), stderr: Type.String(), pidFile: Type.String(),
    readinessUrl: Type.String(),
  }, { additionalProperties: false }),
  async run(params, ctx) {
    const { host, signal } = ctx;
    const { pid } = await host.spawnDetached(params.command, params.args, {
      stdout: params.stdout, stderr: params.stderr,
    });
    try {
      const deadline = host.now() + 10_000;
      for (;;) {
        if (signal.aborted) throw new OperationError("aborted", "Start aborted.");
        if (!host.kill(pid, 0)) throw new OperationError("process", "Service exited.");
        if (host.now() >= deadline) throw new OperationError("connection", "Readiness timed out.");
        let ready = false;
        try {
          ready = (await host.http(params.readinessUrl, { timeoutMs: 250, signal })).status === 200;
        } catch (error) {
          if (!isOperationError(error) || error.reason !== "connection") throw error;
        }
        if (ready) break;
        ctx.progress?.({ message: "Waiting for readiness" });
        await host.sleep(100, signal);
      }
      if (signal.aborted) throw new OperationError("aborted", "Start aborted.");
      host.writeFile(params.pidFile, String(pid), { mode: 0o600, exclusive: true });
      return { kind: "ok" as const, value: { pid } };
    } catch (error) {
      host.kill(pid, "SIGKILL");
      throw error;
    }
  },
});
```

Plugin tests can import `createMemoryOperationHost` from
`@spellkave/tool-contracts/operation/testing`. It exposes a files Map, treats paths
as opaque keys and advances virtual time on sleep. Inject `effects` handlers for
run, spawnDetached, kill and http; unprovided handlers throw configuration errors.
The fake does not model directories, permissions, process execution or network
transport. Verify those through adapter tests using temporary files and processes.

## Invocation lifetime

`withOperationInvocation({ open, close, signal?, interrupts?, stderr?, exit? }, run)` owns one
resource. `open(signal)` acquires it, `run(resource, signal)` uses it, and
`close(resource)` releases it exactly once, including after cancellation or a
failed run. Both acquisition and asynchronous close are awaited. Failed acquisition
must release its own partial resources. Pre-aborted calls skip acquisition; a
resource returned after cancellation is closed without running the body.

The default interrupt source subscribes to process SIGINT. An injected
`OperationInterruptSource.subscribe(callback)` returns an unsubscribe function;
tests and embedded callers can supply their own event source. The listener is
removed in finally after settlement and cleanup, including on failure.

The first interrupt requests cooperative cancellation. The CLI reports a settled
cancellation as an infrastructure error with exit 1, preserving its 0/1/2/3 contract.
A second interrupt within the same invocation writes a warning to stderr that cleanup
may be incomplete, then forces process exit 130. This escape hatch also applies while
acquisition or cleanup is pending, so a non-cooperative operation can be stopped.
`stderr(line)` and `exit(130)` are injectable; their defaults write to process stderr
and call process.exit. The CLI adapter routes the warning through OutputSink.err.
Forced exit bypasses awaited cleanup; it does not change the normal ExitCode union.
A successful value returned after cancellation is discarded. Pending `host.run`
receives the invocation signal and waits for child close before rejecting, so a
finally block can safely release an exclusive lock. Detached children retain their
explicit detached lifetime; cancellation does not automatically signal them.

## Lossless roster result projection

`projectRosterResult(result, { findings? })` in
`@spellkave/tool-contracts/runtime` projects a complete roster result, retaining
its identity as `ok.value` or `rejected.result`. Content (including images),
details, consequences, world deltas, added tools and termination metadata are
never cloned, removed or mutated. An explicit projector remains required by
`operationFromTool`; use `outcome: result => projectRosterResult(result)` for
the shared policy. A JavaScript projector returning a rejection without its
required result throws TypeError. Base OperationOutcome remains unchanged.

`projectRosterResponse(response)` applies the same policy to a successful daemon
reply. Protocol `ok: true` means the tool returned a result, not that the world
accepted an action. Error frames throw OperationError: bad_request and unknown_tool
are configuration failures; tool_error, unknown codes and missing codes are
connection/infrastructure failures. Thrown socket or tool errors are never
converted by inspecting their messages.

| Structured input | Shared projection | CLI policy |
| --- | --- | --- |
| Ordinary result, including one with no details.ok | ok, original value | 0 |
| details.ok false | rejected, generic rejected code, original result | 2 |
| details.ok false with code usage | thrown configuration error | 1 |
| Unknown details.code with explicit ok false | rejected; opaque code stays in original result | 2 |
| Unknown details.code without an explicit refusal | ok | 0 |
| Dispatched/rejected receipt with outcome rejected | rejected, even when outer details.ok is true | 2 |
| Dispatched/rejected receipt with outcome unobserved | unobserved rejection, not a confirmed refusal | 2 |
| Accepted receipt with failed resolution/roll or failure prose | ok; gameplay failure remains a value | 0 |
| Accepted quiet receipt or travelling receipt | ok | 0 |
| Typed pre-dispatch HostCode | rejected with that local code | 2 |
| Explicit refusal with unknown nonempty host_code | unrecognized_host_code; raw value retained in original result | 2 |
| Flat status rejected with refusal_code/failure_kind | generic rejected code with server provenance | 2 |
| Success with supplied advisory findings | ok with findings | 0, or 3 when explicitly opted in |
| MCP isError alone | No evidence of a roster refusal; delivery adapter owns this flag | Delivery-specific |

Only explicit model fields determine rejection. Local host diagnostics stay
separate from server failure_kind/refusal_code; an unknown local diagnostic does
not become a server code. Server refusal provenance is forwarded verbatim, without
fabricating a host_code. Unknown action outcomes remain values for a future
renderer rather than being guessed from prose.

The PLAYER CLI uses this projection now: rejected/unobserved action receipts and
flat pre-dispatch refusals that previously exited 0 now exit 2, while an accepted
failed dice roll stays 0. Final tool_result.ok reflects this classification, and
original details and world events remain intact. Error-frame codes other than
bad_request/unknown_tool now carry infra scope (exit remains 1).

AUTHOR CLI dispatch now runs native operations through the same invocation and exit
adapter. Get/describe code usage exits 1; every other explicit ok false, including
unknown codes, exits 2. Both aliases and explicit tool dispatch retain their
original record envelopes and details. A missing reader uses the native body's
"no admitted instance reader" message. Applyset differences and dry-run differences
remain advisory (3 only by command policy); refused_by_extent is an explicit
command refusal (2). Merely having differences is never rejection.

projectRosterFailure recognizes a structured Error.code baseline_unavailable and
creates a rejected result through the caller's result projector. A matching
message prefix alone remains a thrown infrastructure failure (exit 1). The CLI
retains its named in_world error record for the structured refusal (exit 2).
MCP delivery, response envelopes, notices, hints and human/TOON/SVG rendering
remain adapter responsibilities.

## AUTHOR operation factory

`createAuthorFacingOperations` from `@spellkave/author-tools` (also exported by
its browser entry point) derives all 53 AUTHOR descriptors from
`authorFacingToolDefinitions`, preserving canonical names, schemas, roles, CLI
positionals/examples and presentation order. Tool definition bodies are unchanged.

Choose `world: "none"` for local execution, including a supplied local-folder target,
or `world: "per-call"` for a host-opened live target. The factory exposes the same
roster in either mode: local/live is an invocation choice, not a static split by
tool name. Each operation.run(params, context) requires explicit OperationContext
host/config/signal and, for per-call, a matching world grant. There is no session
mode for AUTHOR operations.

The context callback supplies existing AuthorToolContext ports for each invocation;
for a per-call client typed as AuthorToolContext it can return ctx.world.client.
The optional capabilities callback supplies only explicitly authorized Node ports.
The toolCallId callback supplies the host's invocation identity. All three are
resolved at execution time, after schema/signal/world validation, so a descriptor
can serve distinct callers without caching their targets or credentials.

The factory opens no connections, creates no host and invents no missing
capabilities. Hosts must wire only ports authorized for the chosen local or live
target. Absent connected ports and required Node capabilities remain unavailable.
Complete tool results pass through the shared lossless roster projector; typed
infrastructure failures propagate unchanged. Rendering and resource ownership
remain the caller's responsibilities.

`createAuthorFacingBoundTools(author, invocation, capabilities?)` and
`createBrowserAuthorFacingBoundTools(author, invocation)` now deliver native
operations. Pass an `OperationContext<"none" | "per-call">`: host, config and
signal are required; live delivery also supplies the owned per-call world grant.
The factory creates no host or connection and never closes the caller's client.
Each execute call derives its own signal and call ID. The complete original
success, rejection and usage envelopes are returned, including text/images,
details, added tool names and termination flags. Execution-definition descriptions,
schemas, prompts, roles and order remain intact.

A structured thrown `baseline_unavailable` now returns the native refusal result
for standalone bound consumers, matching existing daemon and CLI delivery:
`{ content: [{ type: "text", text: message }], details: { ok: false,
code: "baseline_unavailable", message } }`. Other infrastructure errors stay thrown.

### Bound-factory migration

| Old call | New call |
|---|---|
| `createAuthorFacingBoundTools(author, capabilities?)` | `createAuthorFacingBoundTools(author, invocation, capabilities?)` |
| `createBrowserAuthorFacingBoundTools(author)` | `createBrowserAuthorFacingBoundTools(author, invocation)` |
| `driveManifestScene(calls, target?)` | `driveManifestScene(calls, invocation, target?)` |
| `createCallerSessionTools(live, player)` | Removed; use `createCallerSessionOperationTools(live, player, invocationBase)` |
| `bindPlayerTool(name, context, caps?, validate?)` | `bindPlayerTool(name, invocation, caps?)` |
| `bindSessionOperations` from `@spellkave/play-tools` | `bindRosterOperations` from `@spellkave/tool-contracts/runtime` (none/per-call/session) |
| Portable `createPlayerFacingTools(context, caps?, validate?, state?)` (also `createSpellkaveTools` and `createDmExtensionTools`) | `createPlayerFacingTools(invocation, caps?, state?)` (same change for all three) |
| Portable `createPlayerFacingToolMap(context, caps?, validate?, state?)` | `createPlayerFacingToolMap(invocation, caps?, state?)` |
| Node role factories `(context)` and Node map `(context, state?)` | Role factories `(invocation)` and map `(invocation, state?)` |
| `createBrainSeat(context, decide)` | `createBrainSeat(invocation, decide)` |
| `orientSeatFromContext(actorId, context, emitter, options?)` | `orientSeatFromContext(actorId, invocation, emitter, options?)` |
| `createPaceTimeTools(port?)` | `createPaceTimeTools(invocation)`; the explicit session client may be undefined to offer no tool |
| `createActingContextTool(selector)` | `createActingContextTool(invocation)`; client supplies both `selector` and current `authority` |
| Catch a structured thrown `baseline_unavailable` from standalone AUTHOR tools | Inspect the returned `details.ok === false` and `details.code === "baseline_unavailable"` |

Use a real `OperationHost` for production and explicit config/signal ports. An
offline test can supply `createMemoryOperationHost()` from
`@spellkave/tool-contracts/operation/testing`. Do not infer a world or synthesize a
host from a tool context. The caller-session factory takes `OperationContextBase`
and borrows the session it already holds. PLAYER/DM bound factories now take
explicit session invocations as described below.

## PLAYER, DM and authority-selected operations

`createPlayerFacingOperations` and `createDmExtensionOperations` in
`@spellkave/play-tools` derive the 23 PLAYER and 17 DM descriptors from their
canonical definition lists. Both require `world: "session"`: even DM encounter
open/close commands act through a held world subscription. An encounter session
is game state, separate from the operation's host-owned connection lifetime.

Create one PlayerToolState for the held SpellkaveToolContext, share it between
PLAYER and DM factories, and reuse those operation arrays across invocations.
The run context must carry that exact held context as world.client, along with
explicit host/config/signal. Dynamic db/actor-client getters can follow the held
session without replacing its observation state. The factory prepares existing
bindings once; the per-invocation operation wrapper creates no tracker or scene
cursor. Each body, refusal classifier and delta/scene/session decorator executes
once. Outcome projection happens after the complete existing result pipeline.

```ts
import {
  createPlayerFacingOperations, createDmExtensionOperations, createPlayerToolState,
  type SpellkaveToolContext,
} from "@spellkave/play-tools";

export function gameplayOperations(context: SpellkaveToolContext, nextCallId: () => string) {
  const state = createPlayerToolState(context);
  const options = { state, toolCallId: nextCallId };
  return {
    player: createPlayerFacingOperations(context, options),
    dm: createDmExtensionOperations(context, options),
  };
}
```

Offered steering parameters follow the same caller capability projection as bound
tools. ReducerPreDispatchError still becomes a structured local host-code refusal.
Native operation schema errors remain thrown ToolArgumentValidationError (CLI exit
1), before dispatch. Agent delivery owns translating that error to a malformed_args
receipt for self-correction: legacy classified act tools retain this behavior now;
MCP/agent adapters must retain it when they migrate onto operations.

`createPaceTimeOperations` in play-tools and `createActingContextOperations` in
`@spellkave/host` expose the two authority-selected descriptors separately. They
are absent from the static 93-tool role union; together all 95 canonical contracts
are accounted for. Pacing uses a caller-owned PaceTimePort; acting selection uses
an ActingContextPort containing selector and current-authority getters. Both take
an explicit toolCallId callback and require the same held port as the session
world.client. They filter initial exposure and recheck current authority before
each run. Publisher pacing is refused; losing a grant cannot leave a cached
operation authorized. These tools keep their existing body/selector checks too.

Existing tool factories, named bindings and createPlayerFacingToolMap retain their
public delivery shapes. Shared role preparation now optionally accepts an existing
PlayerToolState; existing calls keep their defaults. As with AUTHOR delivery, hosts
move those delivery APIs onto native operations when they supply explicit native
ports (host cutover slice). The daemon uses the separate native caller binding now.
Neither an implicit OperationHost nor a compatibility shim is created here.

## Native AUTHOR CLI lifetime

The CLI uses createAuthorFacingOperations with a real Node OperationHost,
resolved configuration provenance and either none or per-call access. Parsing and
schema validation precede acquisition; local commands never connect. The optional
CliExtras.authorInvocation ports permit injecting a native host, external signal,
interrupt source and second-interrupt exit hook without changing existing runCli
calls. ConnectLive receives the invocation signal; acquisition must dispose partial
resources when it throws. A late resource after cancellation is closed without
running the operation. The production connector closes its owner on cancellation.

The first interrupt requests cooperative cancellation, waits for the body and
cleanup, restores the listener, and exits 1. A second interrupt warns on stderr
and forces exit 130; cleanup may be incomplete. No timeout guesses completion.
Progress reaches stderr in every format before the final record. Journaling and
captureDetails run while the resource is open; final records and SVG rendering
follow awaited cleanup, using captured publisher provenance rather than a closed
world port. A cleanup failure therefore emits an infrastructure error instead of
a preceding success record.

projectOperationCli accepts an outcome promise and an output-only context, and
awaits async renderers. An optional renderError preserves an adapter's typed-error
record shape while keeping the shared exit 1 policy. Invocation owners use this
mapper after their own lifetime; it never invokes a callback or opens a world.

## Native caller-session delivery

`createCallerSessionOperationTools(live, playerContext, invocation)` from
`@spellkave/host/authoring` requires an explicit OperationContextBase: real host,
configuration provenance, cancellation and optional progress. It borrows the
caller's existing held session; it opens no world and never supplies actor or
publisher privilege. The daemon supplies its native Node host and session lifetime.
Closing the tool binding cancels its operations and releases its scoped author
port; the caller continues to own world teardown.

PLAYER and DM descriptors share one PlayerToolState and keep their prepared
observation/decorator pipeline across tool-list refreshes. Each invocation gets an
isolated signal and call ID; overlapping reply windows cannot borrow another ID.
AUTHOR descriptors receive per-call access to ports borrowed from the held caller
session. Pacing and acting selection keep their independent held ports. Discovery
and execution still recheck current authority and use the existing acting-body
selection, event/provenance executor and early-release behavior.

The delivery adapter unwraps ok/rejected outcomes to the complete original tool
result, including text/image content, details, consequences, added tool names and
termination flags. A native AUTHOR usage error retains its original result for
agent delivery. `playerArgumentRefusal` shares the existing classified-act
malformed_args receipt translation; other typed schema errors stay thrown. The
daemon's bad_request validation guard, response frames and protocol version stay
unchanged. CLI/MCP consumers now use the same roster classification.

The unused `createCallerSessionTools` export and legacy path have been removed.
Use the existing native `createCallerSessionOperationTools` with explicit
invocation ports. PLAYER/DM role/map factories and Node adapters now deliver native operations;
no implicit hosts are introduced.

The single Node implementation now lives at
`@spellkave/tool-contracts/operation/node`; `@spellkave/cli-plugin` re-exports
createNodeOperationHost unchanged. It owns filesystem, clock, asynchronous process
and HTTP ports directly. The portable operation entry and browser bundles never
import this Node-only subpath. No synchronous process implementation is used by
the native host.

Structured baseline_unavailable exceptions return a native refused ToolResult
through an ok:true daemon response, with details.ok:false. CLI and MCP now
classify that result as a refusal: CLI exits 2 and MCP sets isError:true. The
host-first interval in which MCP left this flag unset is closed. No operation
outcome wrapper enters the wire.

## PLAYER CLI and MCP classification

PLAYER CLI response handling uses projectOperationCli for the shared exit ladder and
projectRosterResponse for native/daemon outcome parity. Rendering keeps the
existing tool_result records and hints. Daemon error frames remain exit 1; rejected
and unobserved values exit 2. Invalid text/image envelopes become typed
infrastructure errors. Session notices now lead CLI output as notice records on
both success and error. Available consequences and pushes remain separate records,
including consequences on typed usage failure.

MCP validates the same text/image envelope with isRosterToolResult and applies
projectRosterResult to complete returned values. It adds isError:true for:

- rejected or unobserved action receipts, even with outer details.ok:true;
- typed local HostCode refusals, including unknown local codes on explicit refusals;
- flat rejected/unobserved status or outcome, or explicit details.ok:false (unknown
  refusal codes and baseline_unavailable included);
- native code:usage failures, retaining their original text/images/details.

Classified-act malformed_args receipts remain complete self-correction receipts;
only their MCP error flag changes. Accepted failed rolls, accepted quiet or
travelling receipts, unknown future outcomes and failure prose alone stay values
without isError:true. Advisory findings and differences alone remain successful.

Protocol error frames always produce MCP errors. Their messages are no longer
decoded as older-daemon world refusal receipts; bad_request, unknown_tool,
tool_error and unknown frame codes cannot become successful world results.
Gateway-only identity checks, feedback, transport redaction, communicate timeout
receipts, causal observation and transcript recording remain at the MCP boundary.

MCP preserves original text/image blocks and structured details on both accepted
and refused results, then relays consequences, world events and leading notices.
Malformed-envelope errors now retain valid piggybacked pushes and notices too.
Rejected map results carry no interactive map link and do not resolve a seat slug;
only successful map delivery adds the optional link. Wire schemas and protocol
version remain unchanged.

## Plugin-declared configuration

SkPlugin.configKeys is enforced at plugin load. A declaration has a unique name,
nonempty description and supported schema. String, Integer, Number and Boolean
schemas are supported, along with unions of string literals. Objects, arrays,
null, mixed unions, references and other compositions fail at load; malformed
bounds or patterns also fail. Names are safe dotted TOML paths, with nonempty
letter/digit/underscore/hyphen components and no prototype-property components.

```ts
import { Type } from "typebox";
import { defineGroup, definePlugin } from "@spellkave/cli-plugin";

const configured = definePlugin({
  package: "example-config-plugin",
  configKeys: [
    { name: "example.backend", description: "World backend",
      schema: Type.Union([Type.Literal("local"), Type.Literal("pool")]) },
    { name: "example.timeout-ms", description: "Timeout in milliseconds",
      schema: Type.Integer({ minimum: 1 }) },
  ],
  root: defineGroup({ name: "example", description: "Example", children: [] }),
});
```

All persisted values remain strings, including numeric and boolean settings:

```toml
[example]
backend = "pool"
timeout-ms = "250"
```

For validation only, numeric and boolean strings are parsed as JSON scalars, then
checked against the declared schema. String and literal-union values are checked
verbatim. The original string reaches OperationConfigValue and SkContext.config,
with global or project provenance; no coercion is exposed to the plugin. A missing
value remains undefined with built-in provenance, displayed as none. Schema
defaults do not supply values. Plugin keys have no implicit environment aliases,
flag aliases, path expansion or relative-path resolution; plugins interpret their
strings themselves.

The CLI uses three load phases:

1. Read the plugin manifest and reject root-command collisions.
2. Import all configured modules, validate declarations, then register key ownership
   and reject duplicate or scalar/table-prefix collisions. Core keys, their TOML
   spelling aliases and the whole author.dependencies namespace are reserved.
3. Read core and admitted plugin values, validate stored values, apply core flags,
   then dispatch using the same cached module imports.

Each package is imported at most once per invocation, including help, list and
config commands. All configured modules must load successfully before config is
read, even when running a core command. Errors name the package or configured
key/source. Imports cannot depend on validation of undiscovered plugin keys.

Plugin values resolve project over global; tracked defaults remain limited to
author.dependencies. config show includes registered keys and provenance, and
help config lists their descriptions and owners in deterministic key order.
Config set/unset admits only core or currently registered keys. Writes preserve
unrelated TOML; unset prunes only empty tables and restores the lower layer.
Unloaded/undeclared TOML stays preserved but is never admitted to effective config.
Every present declared value is validated before command bodies or config writes.

The source-level loadSkConfig/setConfigValue/unsetConfigValue helpers accept an
explicit registry; omitting it means core-only configuration. configRows and
configValues include registered string-keyed values. The existing core development
keys remain built-ins until their separate ownership migration; no plugin aliases
are installed here.

## Bound PLAYER/DM session delivery

Portable role factories, the typed tool map, Node adapters, brain seats and public
orientation take an `OperationContext<"session", SpellkaveToolContext>` instead
of a bare player context. Supply the real host, configuration, cancellation signal
and owned session world grant. These factories open no connections and never
close the caller's client. Each call gets its own signal and ID.

Create `PlayerToolState` once per held context and share it across PLAYER/DM
bindings, maps and roster refreshes. Native operations and bound delivery share
one private preparation pipeline; each result passes the delta/scene/termination
pipeline once. Invalid classified acts still return their original `malformed_args`
receipt with the same result decorations. Other returned success/rejection/usage
envelopes, text/images, consequences, details and metadata stay intact.

The `validateArguments` bypass has been removed. Node adapters now enforce the
canonical offered schema too: pass `{ rev, handle }` to `trace_detail`, rather
than an entire listing row, and send session IDs as decimal strings. Direct calls
raise typed argument errors with field paths. Agent protocol delivery keeps its
existing `bad_request` error envelope naming those fields, so the model can
correct its next call. The native operation API continues to throw typed errors.

Pacing and acting-context bindings also use explicit session invocations and the
existing native authority checks. Pacing's session client is `PaceTimePort` (or
undefined when no connection is offered); acting's is `ActingContextPort`, which
supplies current authority as well as the selector. An unadmitted acting binding
raises the native capability error. The pacing agent adapter retains its existing
revoked-grant diagnostic. Native authority factories retain their APIs.

`bindRosterOperations` in `@spellkave/tool-contracts/runtime` is the shared
lossless adapter for none, per-call and session world needs, used by AUTHOR and
PLAYER/DM delivery. The former play-tools `bindSessionOperations` export and
source module are removed, without an alias. Its callback constructs native descriptors with
the invocation-local call-ID resolver. It preserves canonical execution metadata
and result identity; an optional failure projector belongs to agent delivery.
`bindPlayerTool(name, invocation, capabilities?)` now uses that native adapter too.
Its invocation is `OperationContext<"session", SpellkaveToolContext>`; its validation
bypass is removed. It deliberately adds no role-level world-delta, scene-suppression
or session-termination wrappers, preserving the standalone result contract.
Classified argument failures retain `malformed_args` receipts; other invalid
arguments are typed errors handled by the agent protocol. Operation bodies retain
their existing reader/actor policies.


## Operation-backed CLI verbs

`SkVerb` describes an operation and CLI metadata. It has no `run` method.
`operationVerb(operation, options)` is a pure descriptor constructor;
`defineVerb({ operation, ...options })` is its object-input form. Groups, default
children, declared positionals, configuration keys and help derive from the same
command tree. Existing plugins that use only `definePlugin`, `defineGroup` and
`operationVerb(defineOperation(...), { positionals })` continue unchanged.

The CLI parses and validates arguments, then calls
`runOperationCli(operation, params, context, options)`. Direct adapter callers
use the same function. The context supplies the native host, effective config,
output sink and connection resolver; optional signal/progress/interrupt/exit ports
belong to this invocation. `CliExtras.invocation` supplies these ports to installed
plugins through `runCli`. Operations receive no output or exit channel.

For world `none`, acquisition is forbidden. For `per-call` and `session`, options
must provide `acquire(params, context, signal)`, returning `{ world, close }`.
The grant's world kind and client must match the operation. Acquisition receives
the same live signal as the body; it must dispose partial resources if it throws.
A late resource after cancellation is closed without running the body. `close`
is awaited exactly once before rendering; for a session, it releases this lease
rather than closing a borrowed client. No operation opens its own connection.

A connected descriptor supplies host acquisition separately from its body. This
checked example uses an injected in-memory client; a real host owns its transport:

```ts
import { Type } from "typebox";
import { defineOperation, type OperationContext } from "@spellkave/tool-contracts/operation";
import { operationVerb } from "@spellkave/cli-plugin";
interface Reader { read(): string }
const read = defineOperation({
  world: "session", name: "read", description: "Read held session",
  parameters: Type.Object({}),
  async run(_, ctx: OperationContext<"session", Reader>) {
    return { kind: "ok", value: ctx.world.client.read() };
  },
});
export const readVerb = operationVerb(read, {
  acquire(_params, _ctx, signal) {
    signal.throwIfAborted();
    return {
      world: { kind: "session", connection: { url: "memory", db: "example", profile: undefined },
        client: { read: () => "ready" } },
      close() { /* Release the acquired lease. */ },
    };
  },
});
```

The first interrupt cancels cooperatively and awaits the body and cleanup before
returning exit 1. The listener remains registered through cleanup and is then
removed. A second interrupt warns on stderr and forces exit 130; cleanup may be
incomplete. Progress reaches stderr immediately in human, jsonl and toon; stdout
contains final records only. Typed failures return 1, returned rejections 2, success
0, and opted-in findings 3. Numeric operation outcomes are configuration failures.

These are intentional API breaks, without compatibility overloads:

| Previous API | Replacement |
| --- | --- |
| `SkVerb<P>.run(params, ctx): Promise<ExitCode>` | `SkVerb<P, V, W, Client, Code>.operation`, plus CLI metadata |
| `defineVerb({ name, description, parameters, run })` | `defineVerb({ operation, ...options })` |
| `operationVerb(...).run(...)` | `runOperationCli(operation, params, context, options)` |
| `operationVerb(operation, { context: ... })` | Explicit invocation `SkContext`; connected `acquire` returns a typed grant |
| `runOperationCli(nameMetadata, outputContext, callback, renderOptions)` | Native operation/params/context runner; existing lifetime owners use `projectOperationCli(nameMetadata, outputContext, outcomePromise, renderOptions)` |

Old callback/status plugin descriptors fail validation before execution with a
package-specific error naming `operationVerb(defineOperation(...), { positionals })`.
The demo plugin and packed JavaScript/TypeScript sibling examples use native
operations, while custom renderers preserve their existing output records.

## Native validation file commands

`@spellkave/cli` exports `createValidationFileOperations(services)`,
`ValidationFileServices`, `FileOperation` and `FileOperationOutcome`. The factory
returns `validate`, `lint`, `patch` and `delta` operations, all declaring world
`none`. The CLI prepares their parameters, invokes the shared runner and renders
the existing records and next-step hints separately. No numeric status is an
operation result.

| Operation | Parameters | Result and rejection |
| --- | --- | --- |
| `validate` | `path`, `deps`, `bundle` | `ValidateResult`; `fatal_diagnostics` if `valid` is false |
| `lint` | `path`, `deps`, `bundle` | `LintResult`; findings are advisory, with root findings eligible for strict exit 3 |
| `patch` | `path`, `op`, object `payload`, `output`, `noValidate` | Write result; `validation_refused` when validation prevents writing |
| `delta` | `path`, nonempty `roots` | Offline delta report; `invalid_context` for fatal diagnostics or missing includes |

`FileOperation<P, V, Code>` extends the native operation with a lossless outcome:
its success carries `value: V`, and its declared rejection carries required
`result: V` alongside code/message. The base operation outcome stays unchanged.
Fatal validation, patch refusal and invalid delta context therefore retain every
diagnostic and report field when rendered. Warning-only validate remains successful;
patch still refuses any validation diagnostic, including warnings. Dependency-only
lint findings stay visible in the result and cannot make strict mode fail.

Services are separate ports to preserve filesystem errno and stat/directory fidelity;
a later change can decide whether `OperationHost` should grow those capabilities.
The factory requires supplied services; the CLI wires its existing Node helpers,
while embedded callers and tests can supply results/effects without disk or git.
Each service receives parsed parameters and the invocation's live `AbortSignal`.
Raw file/parse/write errors become typed filesystem errors retaining their messages;
typed operation errors keep their identity. The CLI preserves the previous
`{ kind: "error", scope: "infra", message }` record for these failures.

```ts
import { createValidationFileOperations, type ValidationFileServices } from "@spellkave/cli";
import type { OperationContext } from "@spellkave/tool-contracts/operation";

export async function validateFiles(services: ValidationFileServices, context: OperationContext) {
  const operation = createValidationFileOperations(services).validate;
  const outcome = await operation.run({ path: "manifest.toml", deps: [], bundle: true }, context);
  if (outcome.kind === "rejected") return outcome.result.diagnostics;
  return outcome.value.diagnostics;
}
```

Existing root exports (`ValidateResult`, `LintResult`, `InspectResult`,
`validateBundle`, `lintBundle` and the read helpers) remain usable. `CliExtras.fileServices`
optionally supplies the services to `runCli`; its default is unchanged Node file
behaviour. Help, configured targets, dependencies, stdout records, hint text and
completed-command exits are unchanged in human/jsonl/toon. File invocations now
participate in cooperative interrupt cancellation: first interrupt waits for
settlement and returns 1, second warns and forces 130. Patch checks cancellation
before writing; delta git subprocesses receive the signal. Cancellation cannot
roll back a write that has already started.

## Native render and inspect file commands

`@spellkave/cli` also exports `createRenderingFileOperations(services)` and
`RenderingFileServices`, reusing the lossless `FileOperation` outcome. Its four
`none` operations are:

| Operation | Parameters | Result |
| --- | --- | --- |
| `render` | `input`, `output`, `noValidate` | Write result; declared `validation_refused` retains diagnostics and makes no write |
| `inspect` | `path`, `deps`, `bundle` | Existing `InspectResult` overview |
| `mapInspect` | `path`, `deps`, `bundle`, optional `graphId` | Existing map report, including plain SVG/inventory data |
| `mapRender` | Map parameters plus `output`, `format`, optional `assetRoot` | Existing SVG/HTML file-export report |

The CLI wires its Node helpers through separate effect services. It keeps argument
parsing, configured targets, dependency includes, graph/image aliases, output-file
selection and hints outside operation bodies. `map-render` without `--out` uses
the native map-inspection result and a terminal renderer. `inspect --kind/--id/
--pattern/--schema` retains its existing delegation to the native AUTHOR query
path, including detail records, inbound-reference hints and errors; it does not
wrap a numeric status as an outcome or acquire another invocation.

Terminal image bytes belong exclusively to presentation. JSONL map records retain
the SVG; human and TOON map summaries omit it as before. Human image success emits
the image and compact map hint, while fallback emits the same inventory, summary
and next steps. Rendering is awaited, and a presentation failure yields exit 1
without a preceding success record or a retained invocation listener.
`CliExtras.renderServices` injects manifest/map effects; `CliExtras.filePresentation`
optionally replaces the terminal image backend for embedded callers and offline
tests. Neither port grants output or terminal bytes to an operation body.

```ts
import { createRenderingFileOperations, type RenderingFileServices } from "@spellkave/cli";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
export async function inspectMap(services: RenderingFileServices, context: OperationContext) {
  const operation = createRenderingFileOperations(services).mapInspect;
  return operation.run({ path: "manifest.toml", deps: [], bundle: true, graphId: "region" }, context);
}
```

Existing root exports `inspectBundle`, `mapInspect`, `renderAuthorMap` and their
results remain usable. Render/map file helpers accept an optional signal and
check cancellation before writing; there is no rollback of an already-started
write. Completed records, SVG policy, hints and exits are unchanged. The new
native file-effect paths share first-interrupt cancellation (await settlement,
exit 1) and second-interrupt forced exit 130. The existing query alias remains
on its AUTHOR invocation path.

## Native seed, preparation and skill metadata

`@spellkave/cli` exports `createSeedOperations(services)` and `SeedServices`.
The factory's `dryRun` operation declares world `none`; it flattens every input
and returns all planned root records without a connector or grant. Its `seed`
operation declares `per-call`. The host calls `prepareSeedRoots` before opening
any world, then supplies a fresh `SeedInvocation` containing the target, flattened
roots, database and an empty per-invocation record ledger. The body never opens
or closes its world. `closeSeedInvocation` awaits host cleanup and preserves
partial-write diagnostics if cancellation or close failure occurs.

`SeedServices.flatten(root, signal)` returns a `FlattenedSeedRoot`; its `apply`
port uses the `applySeedRoots` signature. Custom apply services must call `onRoot`
as each verdict is observed so progress and partial-failure diagnostics retain
all known writes, including when a later call throws.

`SeedOperationValue` retains the full `SeedRunResult`, requested `total`, optional
`db` and dry-run marker. The specialized `SeedOperation` retains this value in
both success and its declared `seed_refused` rejection. A server refusal after
earlier roots applied therefore returns exit 2 with every observed record,
including the refused root. Already-applied handling and final summary fields
are unchanged. Existing seed root/result/connector exports remain usable;
`ConnectSeed`, apply options and `applySeedRoots` accept optional cancellation.

`SeedTarget` has a new **required** member, `readAuthoredEntityKeys(bundleIds,
{ signal })`, so a `ConnectSeed` that returns the old shape no longer type-checks.
It reports, per bundle, the entity keys the world holds, or that they could not be
read. A seed replaces each bundle a root names in a header or a row's `bundle_id`.
Before it sends a root, `applySeedRoots` refuses it as a `failed` record when a held
(bundle, key) is missing from the root's `entities` rows (code
`seed_entities_missing`) or the read is unavailable (code
`seed_loss_check_unavailable`), and stops the run. Cancellation during the read
ends the run as cancelled, not as a refusal. Its `replace` option, and the seed
operation's optional `replace` parameter, skip that check.

Seed stdout timing changes deliberately: durable `seed_root` records and the final
`seed_result` are now rendered in order **after body and cleanup settle**. As each
root lands, a message-only `OperationProgress` update reaches stderr in every
format. Structured root records never travel through progress. Cancellation and
transport/cleanup failures remain exit 1. If roots were applied, the typed error
names their count and paths explicitly and carries the complete partial
`SeedOperationValue` as its cause; stderr progress also retains evidence of each
observed apply. Cancellation cannot roll back a completed apply. The generic
invocation helper and exit policy are unchanged.

`createPreparationOperations(services)` and `PreparationServices` provide `none`
operations `authoring` and `skill`. The CLI injects `AuthoringPreparationPorts`
(availability and generator execution) and an installed-package skill path.
`prepareAuthoring(ports, signal, progress?)` returns an `AuthoringPreparationResult`
with captured `AuthoringDiagnostic` stream/message pairs, without an output sink
or numeric status. This replaces the source helper's old `(io) => Promise<number>`
signature; there is no legacy overload. The generator's diagnostics continue to
stream immediately on stderr. A nonzero generator result becomes a typed process
error with the full result as cause, while the CLI preserves the existing
`authoring_step` record and exit 1. The Node adapter awaits child close even when
an abort/spawn error arrives first. Tests supply ports and never execute a command.

```ts
import { createPreparationOperations, type PreparationServices } from "@spellkave/cli";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
export async function locateInstalledSkill(services: PreparationServices, context: OperationContext) {
  return createPreparationOperations(services).skill.run({}, context);
}
```

`CliExtras.seedServices` and `CliExtras.authoringPreparation` inject offline effects;
`connectSeed` remains the host connector. Skill metadata is anchored to the
installed package's URL, independently of invocation cwd. The remaining
`FileCommand.run`/`FILE_COMMANDS` execution model is removed; all file commands use
native descriptors, and `FILE_COMMAND_NAMES` retains its existing values/order.
The heterogeneous command tree erases acquisition parameter types only at the
tree boundary, so strongly typed connected verbs can be grouped while constructors
retain parameter/client/world inference. No operation returns an exit code.

## Native configuration and profile management

`@spellkave/cli` exports `createConfigOperations(services)` and
`ConfigManagementServices`. The factory provides `none` operations `show`, `path`,
`contexts`, `useContext`, `currentContext`, `view`, `set` and `unset`. They return
plain metadata/change values; CLI argument parsing, record kinds, hints and exit
presentation stay outside the bodies. Read-only operations call no mutation port.
Only explicit `use-context` selects a context.

The CLI constructs Node services from its existing `ResolvedSkConfig` snapshot and
plugin registry. It never reloads effective configuration in an operation. Stored
plugin values are validated once per present layer with the existing precedence;
set validates the proposed value once before modification. Set/unset keep the
existing unknown-key rules, TOML preservation, atomic writes and source provenance.
Profile/context display includes only connection metadata and a credential marker,
never a bearer value. `CliExtras.configManagement(snapshot)` optionally supplies
profile/file services for embedded callers and offline tests.

```ts
import { createConfigOperations, type ConfigManagementServices } from "@spellkave/cli";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
export async function inspectConfiguration(services: ConfigManagementServices, context: OperationContext) {
  return createConfigOperations(services).show.run({}, context);
}
```

The source adapter `runProfileCreate(verb, argv, ctx, open?): Promise<number>` is
removed. `prepareProfileCreate(verb, argv, host, open?): PreparedProfileCreate`
returns either native descriptor/parsed parameters or an immediate typed local
collision outcome; it returns no numeric status. The CLI uses the shared native
runner/projector directly. Collision remains a local refusal with zero provisioning
calls, without a fake world grant. The existing `createAuthorProfile`,
`createPlayerProfile` and provisioning exports remain intact. Creating a profile
never selects or replaces the current context, whether unset or already selected.

Credential safety is an intentional failure-message change: untrusted injected
provisioning faults at open/lookup/mint/persist/discard/bind/close are converted to
fixed stage messages, with the original error retained only as an in-memory cause.
No raw message, stack or cause is rendered. The built-in provider's already
sanitized typed errors retain their messages. Existing bind recovery, credential
retention/removal, successful/rejected records, hints and exits are unchanged.
Acquisition and asynchronous close are awaited, listeners are restored, and
cancellation cannot publish a success before cleanup. Config operations now use
the established cooperative interrupt policy (first 1, forced second 130);
configuration writes already started cannot be rolled back.

## Native session management and event drain

Session management uses `createSessionOperations(services)` from
`@spellkave/cli`: `list` and `stop` are world-free operations over
`SessionManagementServices.inventory/request`. Inventory returns `SessionSocket`
entries; requests return `SessionReply` or `"stale"`. Listing never acquires or
starts a daemon. Explicit stop sends the shutdown protocol request; it never
signals a process or deletes a socket. Omitting `stop`'s `sockets` selects the
inventory; an explicit array selects exactly those paths. `SessionManagementResult`
contains the renderable rows. `SessionManagementError` retains all rows when any
request fails, so a batch attempts every selected socket before exit 1. Only
ENOENT/ECONNREFUSED are stale; timeouts, protocol failures, permission errors and
shutdown refusals remain errors. This corrects the former success exit for
transport failures and failed `--all` stops. Inventory ignores unrelated socket
names. CLI selectors and output formats retain their existing spelling.

`drainSessionEvents` declares `world: "session"` and receives a
`SessionEventsClient` grant with only `drain(signal)`. Its host-owned
`SessionEventsAttachment.close()` releases this invocation's local attachment;
it does not terminate the held PLAYER session. The CLI acquires and disposes
through `runOperationCli`, renders ordered pushes after disposal, and keeps an
empty drain silent. Cancellation reaches the local socket request through the
additive `SendSessionRequestOptions.signal` on `@spellkave/host/node`'s
`sendSessionRequest`; settlement destroys that request socket and removes its
abort listener. No daemon protocol change or automatic shutdown is involved.
Ordinary gameplay one-shots keep their existing daemon lifetime.

## Native read-only CLI metadata

`createMetadataOperations(services)` from `@spellkave/cli` provides world-none
`list`, `pluginList`, `help` and `quickStart` operations. `MetadataServices` reads
the resolved invocation registry/configuration and returns metadata; it never
executes the command being described or acquires its world. `MetadataValue`
contains records, human hints or plain lines. The CLI renderer chooses their
stream and format after the shared invocation runner has settled. `list`/`tools`
share one operation, plugin listing retains its records, explicit/flag help
remains plain stdout in every format, and the bare quick start remains stderr.
Default bare `explore` help retains its stderr presentation.

Help builders return presentation data or topic-membership booleans, never
numeric status codes. The metadata runner owns cancellation and uses the shared
outcome-to-exit boundary. Pre-aborted invocations do no metadata reads. The bare
quick start inventories existing session sockets through read-only status ports,
forwards cancellation to an outstanding request and never starts a daemon.
`CliExtras.metadataServices` supplies offline metadata readers; the existing
session management ports can independently supply quick-start inventory.

`cliReference()` remains a synchronous static library function over checked-in
help and registries. It loads neither user configuration nor plugin manifests
and runs no operation. Runtime plugin discovery and configuration resolution stay
in the CLI invocation, so documentation generation cannot depend on a user's
installed plugins or selected world. The final orchestration/error-policy
consolidation is a separate step.

`createVersionOperation(read)` from `@spellkave/cli` is a world-none operation
returning `{ cli: { name, version, commit? }, plugins: [{ name, version, source }] }`.
The caller supplies the installation metadata reader. `sk version` and its global
`--version` alias use that operation and always print one JSON record, independently
of the selected output format. Package versions are read from runtime manifests;
missing versions are null. Plugin source is its resolved package.json path, or
null for loaders without package metadata. Checkout commit discovery reads Git
files, including worktree and packed refs, without starting a process.

MCP and Pi currently bind roster operations, not the CLI management registry or
its local plugin loader. They therefore do not expose this installation operation
as a tool. Direct consumers can invoke the exported operation with their own
metadata reader and operation context, as for other CLI management operations.

## Final CLI orchestration and exit ownership

All CLI execution routes now select native operations or project typed parsing
errors through `projectOperationCli`. No command body returns a numeric status.
Registry aliases and explicit `tool` spellings delegate to the same operation;
explore/get/describe/inspect/explain retain their existing renderers. Explain
uses the canonical declared rejection instead of rechecking a numeric result.
Unknown commands, availability and schema errors throw diagnostics; the process
adapter normalizes them into the shared error boundary. Configuration errors
crossing that boundary have usage scope, and schema-root issues consistently use
`/` in diagnostic text. Existing record kinds and other error messages remain.

The native AUTHOR factory carries applyset differences as advisory
`applyset_differences` findings for a dry run, and extent refusals as
lossless declared rejections. `sk apply -k` opts into
`failOnFindings`; explicit raw registry calls keep findings advisory. Rejections
always exit 2, including a refused dry run that also reports differences; findings
cannot override a rejection with 3. Raw applyset extent refusals now agree with
aliases at exit 2. Successful operations and thrown errors remain 0 and 1.
`EXIT_DIFFERENCES` remains the existing constant, derived from `EXIT_LINT`.

The source export **`finishApplysetVerb` breaks its signature**: it changes from
`(io, verb, details, toolExit, env?) => number` to
`(io, verb, details, env?) => void`. It renders row diffs and guidance only;
callers obtain outcomes/findings from the operation and choose finding policy at
the CLI adapter. There is no old-signature overload or compatibility bridge.

PLAYER dispatch now declares session need and owns its local request attachment
through the shared invocation runner. Cancellation reaches the request socket;
normal disposal never shuts down the daemon. Notices, results, consequences and
pushes render after cleanup. Typed transport/cleanup failures include tool
context; available notices/events survive a cleanup failure. First interrupt
waits for settlement/cleanup and exits 1; forced second interrupt remains 130.
`CliExtras.openPlayerSession` supplies the narrow local attachment for offline
hosts/tests. No protocol change or automatic daemon termination is involved.

Grant restore is a native per-call operation over the existing preview/apply
bodies and caller-authority grant. It reads the artifact through OperationHost,
checks cancellation before applying, awaits close and retains the complete
success/refusal value. Missing files use a typed filesystem diagnostic. No
second execution or numeric wrapper is used. Already applied effects are not
rolled back on cancellation.

`runCli`, `CliIo`, `FILE_COMMAND_NAMES`, `EXIT_*` and static `cliReference()` stay
usable. The installed-consumer proof runs external operation plugins from packed
SDK artifacts with no workspace imports, exercises metadata/help and the
0/1/2/3/advisory ladder, and checks stderr progress without a world or registry
server. The existing packed-consumer check invokes the same proof.
