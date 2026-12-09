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
at `sk example hello Ada`. Configuration declarations are metadata in this step;
the current CLI does not yet apply them.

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
Operations never connect themselves. The current CLI adapter
accepts only none; profile provisioning reuses the same invocation lifetime helper.

operationFromTool in `@spellkave/tool-contracts/runtime` wraps existing roster
bodies. Supply world need, ports, call ID and an explicit RosterOperationOutcome
projector. That type alone carries player codes and server provenance. Its code
list reuses the existing HOST_CODES value set plus rejected/unobserved; runtime
validation checks that list while server provenance fields pass through. The adapter
lowers world need into bindTool's existing requiredCapabilities gate and preserves
other capability checks and result coordination. PLAYER tools require session;
AUTHOR tools use none locally or per-call against a live target. Do not infer
rejection from prose. Long-running services use start/status/stop; watch calls use
progress and abort. Supervised/self-restarting services are not covered yet.

## Management operation ports

Operation bodies import no `node:` modules or `child_process`; use `ctx.host`
for every side effect. Legacy `HostDeps` and `SkContext.host` are unchanged.

`run` captures stdout/stderr until exit and kills its child on abort. Its optional
`env` replaces the whole child environment; omission uses the host environment.
`spawnDetached` has its own process group, appends stdout/stderr to the supplied
files and unrefs the child. It resolves with a pid after spawn, without waiting
for exit, and has no signal parameter. The operation owns subsequent cleanup.
Log directories must exist. `kill` accepts one positive pid and SIGTERM, SIGKILL
or 0 (existence probe); false means absent, while permission errors throw.
It never signals a process group. Pids can be reused: a pid file alone does not
establish ownership of a process in a later invocation.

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
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";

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
          if (!(error instanceof OperationError) || error.reason !== "connection") throw error;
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
