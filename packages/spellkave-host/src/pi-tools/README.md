# Caller tools for Pi

For ready-to-load `player.ts` and `dm.ts` entry points, normal sk profile
configuration, and complete plain pi / headed vega launch lines, see
[Start a player or DM in pi](../../../../docs/guides/run-and-test/pi-roles.md).

`@spellkave/host/pi-tools` is a Node-side, dependency-free Pi adapter inside
host: it borrows the existing caller binding, canonical schemas, result envelopes,
and per-invocation authority checks. A separate package would add workspace and
release configuration without introducing another owner or runtime. The host's
browser-safe root does not import this subpath.

The driver resolves **one profile** and authenticates **one LiveSession**, with
`authorityTools: true`, before handing it to the adapter. Never accept profile,
endpoint, bearer, or actor overrides from the agent. Selecting `AUTHOR` or `PLAYER`
only narrows the session's admitted tools; it grants no authority. An author needs
an already realised, appropriately granted presence. An empty world's publisher
credential alone is not a caller-owned author presence.

An explicit Pi extension can use the following composition (the host supplies the
variables; credentials remain in its private configuration):

```ts
import { createCallerPiTools, createLocalPiMetricsSink } from '@spellkave/host/pi-tools';

export default function extension(pi) {
  let adapter;
  pi.on('session_start', async () => {
    const { live, playerContext, invocation } = await openSelectedProfile();
    adapter = createCallerPiTools(pi, {
      live, playerContext, invocation, role: 'AUTHOR',
      // Omit this option to disable measurements. Use a private local path.
      measure: createLocalPiMetricsSink('/private/run/god-tokens.jsonl'),
    });
    adapter.refresh();
  });
  pi.on('before_agent_start', () => { adapter?.refresh(); });
  pi.on('session_shutdown', async () => {
    adapter?.close();
    await closeSelectedProfile(); // Driver owns the live connection.
  });
}
```

Run Pi with `--no-builtin-tools --no-extensions --no-mcp --no-skills
--no-prompt-templates --no-context-files -e /absolute/extension.ts`. Use a clean
working directory and the installation's normal trust policy. Do not approve a
trust prompt automatically. Disable unrelated resource discovery. Inspect
`pi.getActiveTools()` at session startup and before each agent turn, and refuse
to start a run unless it equals the adapter's returned roster. `refresh()` replaces
the entire active tool set with the caller roster. Retained definitions also
recheck the live roster before execution; the caller binding rechecks again.

Calls serialize across all tools because the caller binding holds acting-body
state. A queued, aborted call never executes. Already running calls use the
canonical binding's session lifetime signal; Pi's individual call signal cannot
interrupt an in-flight BoundTool. Close the binding to abort its lifetime, then
close the live session on shutdown. Do not retry an uncertain world mutation.

The optional JSONL sink uses mode 0600 and refuses symlink destinations. It stores
only the canonical tool name, local sequence, character counts, estimated tokens,
and failure boolean. It never writes arguments, results, errors, call IDs,
profiles, credentials, or endpoint strings. Estimates are `ceil(Unicode code
points / 4)` over the JSON input/result envelope (BigInts become decimal strings),
not provider tokenizer counts or billed tokens. A thrown error is measured as a
text failure envelope. `failed` covers throws, `details.ok === false`, and nested
`details.receipt.outcome === 'rejected'`; inspect the private run transcript for
other semantic refusals. Metrics failures cannot alter the operation outcome.
No network exporter or automatic telemetry is installed.

`registerCallerPiTools` accepts an existing binding for hosts that already own
one and for offline fakes. `createCallerPiTools` constructs exactly
`createCallerSessionOperationTools` on the supplied session. Neither factory opens
connections, provisions roles, runs a shell, or resolves another profile.

## Explicit local publisher mode

Empty-world Genesis needs definition authority. Hosted caller tools deliberately
retain `publisher: false`; direct hosted definition edits and portable applyset
baselines are unavailable. For a local experiment matching publisher CLI authoring,
`createLocalPublisherPiTools(pi, { enabled: true, world, author, invocation })`
wraps the existing canonical AUTHOR operations on a driver-supplied publisher
context. The driver composes `author` with `createWorldAuthorManifestPort`,
`createLiveAuthorTarget`, and its chosen workspace/inspection ports. It resolves
one private publisher profile and world before registration. No file or shell
capabilities are added. The factory refuses unless explicitly enabled, connected
as publisher, and targeting a loopback HTTP URL (`127.0.0.1`, `localhost`, or `::1`)
without credentials, paths, query strings, or fragments. It rechecks publisher
status and the world lifetime for every invocation. It does not open a world,
provision roles, supply credentials, or change caller admission/server authority.
This mode is off by default and cannot be used for hosted worlds. Players always
use `createCallerPiTools`.

When the Pi API offers `on('tool_result')`, the adapter also records schema
validation failures that Pi rejects before calling `execute`, and avoids counting
executed calls twice. Closing the adapter detaches that observer. A minimal host
without this event port measures only calls that reach the adapter; reconcile
pre-dispatch refusals from its own transcript in that case.
