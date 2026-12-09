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
a result finding.

OperationContext supplies host, signal and configuration. Process execution is
asynchronous and cancellable. Direct callers supply their own AbortSignal;
the CLI adapter's default signal does not yet receive Ctrl-C. World none grants
no connection access. Per-call and session operations receive already-open
host-owned grants; metadata includes only url, db and profile, without credentials.
Operations never connect themselves. The current CLI adapter
accepts only none; connected CLI open/close lifecycles and process cancellation
wiring belong to step d.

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
