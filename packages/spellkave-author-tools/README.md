# @spellkave/author-tools

`spellkave_applyset_apply` accepts exactly one input mode: `dir` for a local host
with a filesystem port, or `source` for an invocation-local payload.

```sh
npm install @spellkave/author-tools
```

[Guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/guides/build-tools/authoring-tools.md) · [API reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/author-tools.md)

## Native AUTHOR operations

`createAuthorFacingOperations` derives all 50 AUTHOR descriptors from the same
canonical definitions as `createAuthorFacingBoundTools`. Choose `none` for a local
target or `per-call` for a host-opened live target; provide the invocation's real
host, configuration and signal when running an operation.

```ts
import { createAuthorFacingOperations, type AuthorToolContext } from "@spellkave/author-tools";
import type { OperationContext } from "@spellkave/tool-contracts/operation";

export async function authorDocs(author: AuthorToolContext, invocation: OperationContext) {
  const operations = createAuthorFacingOperations({
    world: "none",
    context: () => author,
    toolCallId: () => "author-docs",
  });
  const docs = operations.find(operation => operation.name === "spellkave_docs");
  if (!docs) throw new Error("AUTHOR docs operation missing");
  return docs.run({}, invocation);
}
```

The existing bound-tool delivery stays on its current `bindTool` path until its
hosts migrate to operations (host cutover slice). Both paths use one
definition list, with parity checks for names, schemas, metadata and order.
See the [operation guide](../spellkave-cli-plugin/docs/operations.md#author-operation-factory).

Bound delivery also runs these operations. Call
`createAuthorFacingBoundTools(author, invocation, capabilities?)` or
`createBrowserAuthorFacingBoundTools(author, invocation)` with explicit host,
configuration and signal ports; supply a per-call world grant for live delivery.
The scene driver takes `driveManifestScene(calls, invocation, target?)`.
[Migration table](../spellkave-cli-plugin/docs/operations.md#bound-factory-migration).
