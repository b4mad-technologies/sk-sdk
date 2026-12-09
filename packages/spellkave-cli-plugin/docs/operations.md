# Writing operations and plugins

An operation is a library function with a TypeBox parameter schema. Its result
is a value: it has no output sink and returns no exit status. Import the small,
roster-free entry point from `@spellkave/tool-contracts/operation`.

This example is typechecked by `pnpm docs:check`. The operation can be called
directly using an injected OperationContext, or mounted as a CLI plugin verb.

```ts
import { Type } from "typebox";
import { defineOperation, type OperationContext, type OperationConfigKey } from "@spellkave/tool-contracts/operation";
import { defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";

export const greeting = defineOperation({ world: "none",
  name: "hello",
  description: "Return a greeting",
  parameters: Type.Object({ name: Type.String() }, { additionalProperties: false }),
  async run(params) {
    // params.name is inferred as string. No printing or process.exit here.
    return { kind: "ok" as const, value: { greeting: `Hello ${params.name}` } };
  },
});

export async function greetDirectly(context: OperationContext) {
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

Install the plugin package beside the manifest named by SPELLKAVE_PLUGIN_MANIFEST,
then list it in that manifest's sk.plugins array with package and group names.
Resolution starts at the manifest's directory, including outside the workspace.
The example mounts at `sk example hello Ada`. Plugin configuration declarations
are additive metadata in this step; the current CLI does not yet load their values.

OperationOutcome discriminates success with a typed value from rejection with a
closed code and message. Reuse HostCode for local rejection; use rejected for
server rejection or unobserved for an unconfirmed outcome, retaining server
failure_kind/refusal_code without translating them into local codes. Throw
ToolArgumentValidationError for usage, ToolCapabilityUnavailableError for missing
ports and OperationError for configuration, connection, filesystem, process or
cancellation failures. Unexpected programmer exceptions propagate.

Success may carry advisory findings. The CLI adapter renders through OutputSink
and maps success to 0, usage/configuration errors to 1, rejection/infrastructure
errors to 2, and success with findings to 3. Custom presentation stays in the
adapter's render option. Progress is optional and may be ignored.

OperationContext supplies an AbortSignal and explicit host, configuration and
world grants. Process execution returns a Promise and accepts cancellation;
nonzero process status is captured data, while spawn failures throw. Direct
callers supply their own context. CLI adapter tests can inject one through the
context option. The host supplies an already-open world grant for per-call or session; none has
no connection access. Operations never open a world themselves.

For an existing roster ToolDefinition, use operationFromTool from
`@spellkave/tool-contracts/runtime`. Supply the world lifetime, runtime ports, a tool call ID and an
explicit outcome projector. Binding preserves argument/capability checks and
result coordination; the projector owns interpretation of the specific tool's
result. Do not infer rejection from prose or a guessed envelope shape. Existing
tool bodies and production callers remain unchanged in this additive step.

Every operation declares world as none, per-call or session. The matching
context grant contains connection metadata and a host-owned typed client.
A CLI adapter for a connected operation requires a context factory; only file
operations get a default context. This lowers to the existing requiredCapabilities
world gate. PLAYER tools need session; AUTHOR tools use none locally or per-call
against a live target. Long-running services use start/status/stop; watch calls
use progress and abort. Supervised services are not covered yet.
